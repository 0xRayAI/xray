//! One foundry's shop on NEAR. The vault is this contract.
//! The customer pays this account. A valid payment is kept and the job is posted.
//! This contract pays the agent wallet, or refunds the buyer.
//! A short payment, an empty message, or text over 280 characters is returned in full.
//! `bind_job` still posts a job after an escrow deal is funded. That path pays through the escrow.
//! The buyer refunds on the escrow. `refund_expired` records that refund here.
//! `/` is this contract's shop page. `/directory` names this shop.
//! A deploy may store one Dynamo citation. Empty means this deploy did not ask.
//! When `new` is given a directory, it calls `register` there before the key is deleted.
//! A short name, one category, and three https links may be set only in `new`. `get_card` returns them.
//! There is no admin method and no second shop.

use near_sdk::json_types::{Base64VecU8, U128};
use near_sdk::store::Vector;
use near_sdk::{env, ext_contract, near, require, AccountId, BorshStorageKey, Gas, NearToken, PanicOnDefault, Promise, PromiseOrValue, PromiseResult};

const MAX_TEXT: usize = 280;
const MIN_USDC: u128 = 1_000_000;
const MAX_PAGE: u64 = 50;
const USDC_TESTNET: &str = "3e2210e1184b45b64c8a434c0a7e7b23cc04ea7eb7a6c3c32520d03d4afcb8af";
const USDC_MAINNET: &str = "17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1";
const GAS_ESCROW: Gas = Gas::from_tgas(40);
const GAS_CONTINUE: Gas = Gas::from_tgas(80);
const GAS_RECEIPT: Gas = Gas::from_tgas(30);
const GAS_ON_RECEIPT: Gas = Gas::from_tgas(40);
const GAS_REGISTER: Gas = Gas::from_tgas(130);
const MAX_NAME: usize = 48;
const MAX_CATEGORY: usize = 32;
const MAX_URL: usize = 160;

#[near(serializers = [borsh])]
#[derive(BorshStorageKey)]
enum Prefix {
    Jobs,
    Deals,
}

#[near(serializers = [borsh, json])]
#[derive(Clone)]
pub struct Job {
    pub id: u64,
    pub buyer: AccountId,
    pub brief: String,
    pub escrow_id: u64,
    pub status: String,
    pub claimer: Option<AccountId>,
    pub result: Option<String>,
    /// Set only after the receipt row matches. Empty means this job is not checked.
    pub checked_verdict: String,
    pub checked_citation: String,
    pub expires_at: String,
    pub claim_deadline: String,
    pub settle_step: String,
    pub payout: Option<AccountId>,
    pub amount: u128,
    /// True after this job's amount was seen in the foundry balance.
    pub saw_credit: bool,
}

#[near(serializers = [json])]
pub struct Web4Request {
    path: String,
}

#[near(serializers = [json])]
pub struct Web4Response {
    #[serde(rename = "contentType")]
    content_type: String,
    body: Base64VecU8,
    status: u16,
}

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct Mailbox {
    escrow_account: AccountId,
    token_id: AccountId,
    payee: Option<AccountId>,
    foundry_id: AccountId,
    foundry_pk: String,
    claim_window_ns: u64,
    submit_window_ns: u64,
    network: String,
    next_id: u64,
    jobs: Vector<Job>,
    deals: near_sdk::store::LookupMap<u64, u64>,
    /// Empty when this deploy did not ask Dynamo. Otherwise 64 lowercase hex.
    dynamo_citation: String,
    /// Set only in `new`. Empty stays blank. There is no update method.
    display_name: String,
    service_url: String,
    github_url: String,
    x_url: String,
    /// Set only in `new`. Empty stays blank. There is no update method.
    category: String,
    /// The only account whose receipt this inbox will file.
    judge: AccountId,
    receipt_contract: AccountId,
}

// `ext_contract` turns this trait into `ext_escrow` calls. rustc does not count that as a use.
#[allow(dead_code)]
#[ext_contract(ext_escrow)]
trait EscrowOps {
    fn accept(&mut self, deal_id: u64, nonce: String, signature: String);
    fn release_after_timeout(&mut self, deal_id: u64);
    fn withdraw(&mut self);
    fn get_deal(&self, deal_id: u64) -> near_sdk::serde_json::Value;
    fn get_token_id(&self) -> AccountId;
    fn get_creator_pk(&self) -> String;
    fn get_balance(&self, account_id: AccountId) -> U128;
    fn get_pending(&self, account_id: AccountId) -> near_sdk::serde_json::Value;
}

// `new` calls this when a directory account is set. The directory then calls `get_card`.
#[allow(dead_code)]
#[ext_contract(ext_directory)]
trait DirectoryOps {
    fn register(&mut self, mailbox: AccountId);
}

#[allow(dead_code)]
#[ext_contract(ext_receipt)]
trait ReceiptOps {
    fn get_job_proof(&self, mailbox: AccountId, job_id: u64) -> Option<JobProofView>;
}

#[allow(dead_code)]
#[ext_contract(ext_token)]
trait TokenOps {
    fn ft_transfer(&mut self, receiver_id: AccountId, amount: U128, memo: Option<String>);
    fn ft_balance_of(&self, account_id: AccountId) -> U128;
}

/// A direct hire still holds its USDC. An accepted or refunded job does not.
/// An escrow job holds its USDC on the escrow, not here.
fn holds_direct(escrow_id: u64, status: &str) -> bool {
    escrow_id == 0
        && matches!(
            status,
            "posted" | "claimed" | "submitted" | "paying" | "refunding" | "settling"
        )
}

const SWEEP_KEY: &[u8] = b"xray-sweep";

fn sweep_busy() -> bool {
    env::storage_has_key(SWEEP_KEY)
}

fn set_sweep(on: bool) {
    if on {
        env::storage_write(SWEEP_KEY, b"1");
    } else {
        env::storage_remove(SWEEP_KEY);
    }
}

/// A non-empty text of at most 280 characters.
fn within_text(text: &str) -> bool {
    !text.is_empty() && text.chars().count() <= MAX_TEXT
}

/// 1 USDC or more, and a non-empty text no longer than 280 characters, is a hire.
fn hire_text(amount: u128, msg: &str) -> Option<&str> {
    if amount < MIN_USDC || !within_text(msg) {
        return None;
    }
    Some(msg)
}

/// A direct hire refunds to the buyer after its window. A submitted job pays the foundry instead.
fn hire_can_refund(status: &str, now: u64, expires_at: u64, claim_deadline: u64) -> bool {
    match status {
        "posted" => expires_at > 0 && now > expires_at,
        "claimed" => claim_deadline > 0 && now > claim_deadline,
        _ => false,
    }
}

#[near(serializers = [json])]
#[derive(Clone)]
struct JobProofView {
    container_id: String,
    container_hash: String,
    result_hash: String,
    verdict: String,
    creator: AccountId,
}

#[near]
impl Mailbox {
    #[init]
    pub fn new(
        escrow_account: AccountId,
        token_id: AccountId,
        payee: Option<AccountId>,
        foundry_id: AccountId,
        foundry_pk: String,
        claim_window_ns: u64,
        submit_window_ns: u64,
        network: String,
        // JSON key is required. Null or blank means this deploy did not ask Dynamo.
        dynamo_citation: Option<String>,
        // JSON key is required. Null means this shop does not register.
        directory_account: Option<AccountId>,
        // JSON keys are required. Null or blank stays blank. There is no update method.
        display_name: Option<String>,
        service_url: Option<String>,
        github_url: Option<String>,
        x_url: Option<String>,
        // JSON key is required. Null or blank stays blank. There is no update method.
        category: Option<String>,
        judge: AccountId,
        receipt_contract: AccountId,
    ) -> Self {
        let here = env::current_account_id().to_string();
        assert_init(
            &network,
            &here,
            escrow_account.as_str(),
            foundry_id.as_str(),
            token_id.as_str(),
            payee.as_ref().map(|id| id.as_str()),
        );
        require!(foundry_pk.len() == 64, "foundry key is required");
        require!(claim_window_ns > 0 && submit_window_ns > 0, "window is required");
        let dynamo_citation = match citation_stored(dynamo_citation.as_deref()) {
            Ok(value) => value,
            Err(message) => env::panic_str(message),
        };
        let display_name = match stored_name(display_name.as_deref()) {
            Ok(value) => value,
            Err(message) => env::panic_str(message),
        };
        let service_url = match stored_https(service_url.as_deref(), LinkSlot::Service) {
            Ok(value) => value,
            Err(message) => env::panic_str(message),
        };
        let github_url = match stored_https(github_url.as_deref(), LinkSlot::Github) {
            Ok(value) => value,
            Err(message) => env::panic_str(message),
        };
        let x_url = match stored_https(x_url.as_deref(), LinkSlot::X) {
            Ok(value) => value,
            Err(message) => env::panic_str(message),
        };
        let category = match stored_category(category.as_deref()) {
            Ok(value) => value,
            Err(message) => env::panic_str(message),
        };
        require!(judge != receipt_contract, "judge is the receipt contract");
        let judge = checked_party(&network, &here, &escrow_account, &judge);
        let receipt_contract = checked_party(&network, &here, &escrow_account, &receipt_contract);
        if let Some(directory) = directory_account {
            require!(directory != env::current_account_id(), "directory is this shop");
            let suffix_ok = if network == "mainnet" {
                directory.as_str().ends_with(".near")
            } else {
                directory.as_str().ends_with(".testnet")
            };
            require!(suffix_ok, "directory account has the wrong suffix");
            let _registered = ext_directory::ext(directory)
                .with_static_gas(GAS_REGISTER)
                .register(env::current_account_id());
        }
        Self {
            escrow_account,
            token_id,
            payee,
            foundry_id,
            foundry_pk,
            claim_window_ns,
            submit_window_ns,
            network,
            next_id: 1,
            jobs: Vector::new(Prefix::Jobs),
            deals: near_sdk::store::LookupMap::new(Prefix::Deals),
            dynamo_citation,
            display_name,
            service_url,
            github_url,
            x_url,
            category,
            judge,
            receipt_contract,
        }
    }

    /// The customer pays this shop. One USDC and a short text is kept and posted.
    /// Anything else is returned in full. The USDC stays here until release or refund.
    pub fn ft_on_transfer(&mut self, sender_id: AccountId, amount: U128, msg: String) -> PromiseOrValue<U128> {
        require!(env::predecessor_account_id() == self.token_id, "only the token");
        if hire_text(amount.0, &msg).is_none() {
            return PromiseOrValue::Value(amount);
        }
        let id = self.next_id;
        self.next_id += 1;
        let expires = env::block_timestamp().saturating_add(self.claim_window_ns);
        self.jobs.push(Job {
            id,
            buyer: sender_id,
            brief: msg,
            escrow_id: 0,
            status: "posted".to_string(),
            claimer: None,
            result: None,
            checked_verdict: String::new(),
            checked_citation: String::new(),
            expires_at: expires.to_string(),
            claim_deadline: "0".to_string(),
            settle_step: String::new(),
            payout: None,
            amount: amount.0,
            saw_credit: false,
        });
        PromiseOrValue::Value(U128(0))
    }

    /// The foundry releases the held USDC to the agent wallet.
    pub fn withdraw_paid(&mut self, id: u64) -> Promise {
        require!(env::predecessor_account_id() == self.foundry_id, "only the foundry");
        require!(!sweep_busy(), "sweep in progress");
        let receiver = self.payee.clone().unwrap_or_else(|| self.foundry_id.clone());
        let token = self.token_id.clone();
        let amount = {
            let job = self.job_mut(id);
            require!(job.escrow_id == 0, "this job pays through the escrow");
            require!(job.status == "submitted", "job is not ready to pay");
            let amount = U128(job.amount);
            job.status = "paying".to_string();
            amount
        };
        ext_token::ext(token)
            .with_attached_deposit(NearToken::from_yoctonear(1))
            .with_static_gas(Gas::from_tgas(15))
            .ft_transfer(receiver, amount, None)
            .then(Self::ext(env::current_account_id()).with_static_gas(Gas::from_tgas(10)).on_paid(id))
    }

    #[private]
    pub fn on_paid(&mut self, id: u64) {
        let failed = !matches!(env::promise_result(0), PromiseResult::Successful(_));
        let receiver = self.payee.clone().unwrap_or_else(|| self.foundry_id.clone());
        let job = self.job_mut(id);
        if job.status != "paying" || job.escrow_id != 0 {
            return;
        }
        if failed {
            job.status = "submitted".to_string();
            return;
        }
        job.payout = Some(receiver);
        job.status = "accepted".to_string();
    }

    /// Send a direct hire back to the buyer after the claim window, or after the submit window.
    pub fn refund_hire(&mut self, id: u64) -> Promise {
        require!(!sweep_busy(), "sweep in progress");
        let now = env::block_timestamp();
        let token = self.token_id.clone();
        let (buyer, amount) = {
            let job = self.job_mut(id);
            require!(job.escrow_id == 0, "this job pays through the escrow");
            let expires = job.expires_at.parse::<u64>().unwrap_or(0);
            let deadline = job.claim_deadline.parse::<u64>().unwrap_or(0);
            require!(
                hire_can_refund(&job.status, now, expires, deadline),
                "job is not ready to refund"
            );
            let buyer = job.buyer.clone();
            let amount = U128(job.amount);
            job.settle_step = job.status.clone();
            job.status = "refunding".to_string();
            (buyer, amount)
        };
        ext_token::ext(token)
            .with_attached_deposit(NearToken::from_yoctonear(1))
            .with_static_gas(Gas::from_tgas(15))
            .ft_transfer(buyer, amount, None)
            .then(Self::ext(env::current_account_id()).with_static_gas(Gas::from_tgas(10)).on_refund(id))
    }

    #[private]
    pub fn on_refund(&mut self, id: u64) {
        let failed = !matches!(env::promise_result(0), PromiseResult::Successful(_));
        let job = self.job_mut(id);
        if job.status != "refunding" {
            return;
        }
        if failed {
            job.status = job.settle_step.clone();
            job.settle_step.clear();
            return;
        }
        job.payout = Some(job.buyer.clone());
        job.status = "refunded".to_string();
    }

    /// A plain transfer never calls this contract, so it has no sender and no job.
    /// The foundry sends that leftover to the payee. Open jobs stay put.
    pub fn withdraw_surplus(&mut self) -> Promise {
        require!(env::predecessor_account_id() == self.foundry_id, "only the foundry");
        require!(!sweep_busy(), "sweep in progress");
        require!(!self.direct_in_flight(), "a payment is in flight");
        set_sweep(true);
        let token = self.token_id.clone();
        let here = env::current_account_id();
        ext_token::ext(token)
            .with_static_gas(Gas::from_tgas(10))
            .ft_balance_of(here)
            .then(Self::ext(env::current_account_id()).with_static_gas(Gas::from_tgas(50)).on_surplus())
    }

    #[private]
    pub fn on_surplus(&mut self) -> PromiseOrValue<()> {
        let balance = match env::promise_result(0) {
            PromiseResult::Successful(bytes) => parse_u128(&bytes).unwrap_or(0),
            _ => {
                set_sweep(false);
                return PromiseOrValue::Value(());
            }
        };
        let held = self.held_direct();
        if balance <= held {
            set_sweep(false);
            return PromiseOrValue::Value(());
        }
        let receiver = self.payee.clone().unwrap_or_else(|| self.foundry_id.clone());
        let token = self.token_id.clone();
        PromiseOrValue::Promise(
            ext_token::ext(token)
                .with_attached_deposit(NearToken::from_yoctonear(1))
                .with_static_gas(Gas::from_tgas(15))
                .ft_transfer(receiver, U128(balance - held), None)
                .then(Self::ext(env::current_account_id()).with_static_gas(Gas::from_tgas(10)).on_surplus_sent()),
        )
    }

    #[private]
    pub fn on_surplus_sent(&mut self) {
        set_sweep(false);
    }

    pub fn get_jobs(&self, status: Option<String>, from: u64, limit: u64) -> Vec<Job> {
        let cap = if limit == 0 { 0 } else { limit.min(MAX_PAGE) };
        let mut out = Vec::new();
        for job in self.jobs.iter() {
            if job.id < from {
                continue;
            }
            if status.as_ref().is_some_and(|want| want != &job.status) {
                continue;
            }
            out.push(job.clone());
            if out.len() as u64 >= cap {
                break;
            }
        }
        out
    }

    pub fn claim_job(&mut self, id: u64) {
        let window = self.submit_window_ns;
        let caller = env::predecessor_account_id();
        require!(caller == self.foundry_id, "only the foundry claims");
        let job = self.job_mut(id);
        require!(job.status == "posted", "job is not posted");
        let now = env::block_timestamp();
        require!(now <= parse_ns(&job.expires_at), "job has expired");
        job.claimer = Some(caller);
        job.status = "claimed".to_string();
        job.claim_deadline = now.saturating_add(window).to_string();
    }

    pub fn submit_result(&mut self, id: u64, result: String) -> Promise {
        require!(within_text(&result), "bad result");
        require!(result_cites_dynamo(&result), "dynamo was not called");
        let caller = env::predecessor_account_id();
        let job = self.job_mut(id);
        require!(job.status == "claimed", "job is not claimed");
        require!(job.claimer.as_ref() == Some(&caller), "only the claimer submits");
        require!(env::block_timestamp() <= parse_ns(&job.claim_deadline), "submit window has passed");
        let receipt = self.receipt_contract.clone();
        ext_receipt::ext(receipt)
            .with_static_gas(GAS_RECEIPT)
            .get_job_proof(env::current_account_id(), id)
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_ON_RECEIPT)
                    .on_receipt(id, result),
            )
    }

    /// Files the result only when the pinned judge stored this exact text.
    #[private]
    pub fn on_receipt(&mut self, id: u64, result: String) {
        let bytes = match env::promise_result(0) {
            PromiseResult::Successful(bytes) => bytes,
            _ => env::panic_str("receipt was not read"),
        };
        let row = near_sdk::serde_json::from_slice::<Option<JobProofView>>(&bytes)
            .ok()
            .flatten()
            .unwrap_or_else(|| env::panic_str("receipt is missing"));
        if let Err(message) = receipt_matches(&row, &result, &self.judge) {
            env::panic_str(message);
        }
        let job = self.job_mut(id);
        require!(job.status == "claimed", "job is not claimed");
        require!(job.claimer.is_some(), "only the claimer submits");
        require!(env::block_timestamp() <= parse_ns(&job.claim_deadline), "submit window has passed");
        job.checked_verdict = row.verdict.clone();
        job.checked_citation = row.container_hash.trim_start_matches("0x").to_string();
        job.result = Some(result);
        job.status = "submitted".to_string();
    }

    /// Record a refund the buyer already took on the escrow.
    /// The escrow accepts `refund_late` only from the client account, so this
    /// contract cannot take that call for them.
    pub fn refund_expired(&mut self, id: u64) -> Promise {
        require!(!sweep_busy(), "sweep in progress");
        let (deal_id, status) = {
            let job = self.job_mut(id);
            (job.escrow_id, job.status.clone())
        };
        require!(deal_id != 0, "this job pays the payee directly");
        require!(
            status == "posted" || status == "claimed" || status == "submitted",
            "job is not refundable"
        );
        ext_escrow::ext(self.escrow_account.clone())
            .with_static_gas(Gas::from_tgas(15))
            .get_deal(deal_id)
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(Gas::from_tgas(20))
                    .on_refund_seen(id),
            )
    }

    #[private]
    pub fn on_refund_seen(&mut self, id: u64) {
        let state = match env::promise_result(0) {
            PromiseResult::Successful(bytes) => near_sdk::serde_json::from_slice::<near_sdk::serde_json::Value>(&bytes)
                .ok()
                .and_then(|value| value.get("state").and_then(|item| item.as_str()).map(|text| text.to_string()))
                .unwrap_or_default(),
            _ => env::panic_str("escrow deal was not read"),
        };
        require!(state == "Refunded", "escrow has not refunded this deal");
        let job = self.job_mut(id);
        require!(
            job.status == "posted" || job.status == "claimed" || job.status == "submitted",
            "job is not refundable"
        );
        job.status = "refunded".to_string();
    }

    /// Buyer accepts. The mailbox calls the escrow, withdraws, then pays the payee.
    pub fn accept(&mut self, id: u64, nonce: String, signature: String) -> Promise {
        let deal_id = self.start_settle(id, true);
        ext_escrow::ext(self.escrow_account.clone())
            .with_static_gas(GAS_ESCROW)
            .accept(deal_id, nonce, signature)
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_CONTINUE)
                    .on_settle_step(id),
            )
    }

    pub fn release_timeout(&mut self, id: u64) -> Promise {
        let (deal_id, status, expires_at) = {
            let job = self.job_mut(id);
            (job.escrow_id, job.status.clone(), job.expires_at.clone())
        };
        require!(deal_id != 0, "this job pays the payee directly");
        require!(status == "submitted", "job is not submitted");
        require!(env::block_timestamp() > parse_ns(&expires_at), "submit window has not passed");
        self.mark_settling(id);
        let deal_id = deal_id;
        ext_escrow::ext(self.escrow_account.clone())
            .with_static_gas(GAS_ESCROW)
            .release_after_timeout(deal_id)
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_CONTINUE)
                    .on_settle_step(id),
            )
    }

    /// Read this deal, the foundry balance, and that account's one pending withdraw.
    /// Accepted means this job's credit was seen, then the pending withdraw cleared
    /// and the balance was zero. A global zero while a withdraw is in flight is not
    /// accepted. A second job needs its own sight of the credit.
    pub fn retry_settle(&mut self, id: u64) -> Promise {
        let (deal_id, status) = {
            let job = self.job_mut(id);
            (job.escrow_id, job.status.clone())
        };
        require!(status == "settling", "job is not settling");
        let foundry = self.foundry_id.clone();
        ext_escrow::ext(self.escrow_account.clone())
            .with_static_gas(Gas::from_tgas(15))
            .get_deal(deal_id)
            .and(
                ext_escrow::ext(self.escrow_account.clone())
                    .with_static_gas(Gas::from_tgas(15))
                    .get_balance(foundry.clone()),
            )
            .and(
                ext_escrow::ext(self.escrow_account.clone())
                    .with_static_gas(Gas::from_tgas(10))
                    .get_pending(foundry),
            )
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(Gas::from_tgas(20))
                    .on_retry_checked(id),
            )
    }

    #[private]
    pub fn on_retry_checked(&mut self, id: u64) {
        let released = match env::promise_result(0) {
            PromiseResult::Successful(bytes) => deal_state_is(&bytes, "Released"),
            _ => false,
        };
        let balance = match env::promise_result(1) {
            PromiseResult::Successful(bytes) => parse_u128(&bytes).unwrap_or(u128::MAX),
            _ => u128::MAX,
        };
        let pending_clear = match env::promise_result(2) {
            PromiseResult::Successful(bytes) => pending_in_flight(&bytes) == Some(false),
            _ => false,
        };
        let job = self.job_mut(id);
        if job.status != "settling" {
            return;
        }
        let moved = next_settle(
            &job.settle_step,
            released,
            balance,
            pending_clear,
            job.amount,
            job.saw_credit,
        );
        job.settle_step = moved.step;
        job.saw_credit = moved.saw_credit;
        if moved.accepted {
            job.status = "accepted".to_string();
        }
    }

    pub fn bind_job(&mut self, deal_id: u64, brief: String) -> Promise {
        require!(within_text(&brief), "bad brief");
        require!(self.deals.get(&deal_id).is_none(), "deal is already bound");
        let buyer = env::predecessor_account_id();
        ext_escrow::ext(self.escrow_account.clone())
            .with_static_gas(Gas::from_tgas(15))
            .get_deal(deal_id)
            .and(
                ext_escrow::ext(self.escrow_account.clone())
                    .with_static_gas(Gas::from_tgas(10))
                    .get_token_id(),
            )
            .and(
                ext_escrow::ext(self.escrow_account.clone())
                    .with_static_gas(Gas::from_tgas(10))
                    .get_creator_pk(),
            )
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(Gas::from_tgas(30))
                    .on_bind(buyer, deal_id, brief),
            )
    }

    #[private]
    pub fn on_bind(&mut self, buyer: AccountId, deal_id: u64, brief: String) {
        require!(self.deals.get(&deal_id).is_none(), "deal is already bound");
        let deal_bytes = match env::promise_result(0) {
            PromiseResult::Successful(bytes) => bytes,
            _ => env::panic_str("escrow deal was not read"),
        };
        let token_bytes = match env::promise_result(1) {
            PromiseResult::Successful(bytes) => bytes,
            _ => env::panic_str("escrow token was not read"),
        };
        let pk_bytes = match env::promise_result(2) {
            PromiseResult::Successful(bytes) => bytes,
            _ => env::panic_str("escrow creator was not read"),
        };
        let price = near_sdk::serde_json::from_slice::<near_sdk::serde_json::Value>(&deal_bytes)
            .ok()
            .map(|value| deal_price(&value))
            .unwrap_or(0);
        require!(
            deal_funded(
                &deal_bytes,
                price,
                buyer.as_str(),
                &token_bytes,
                &pk_bytes,
                self.token_id.as_str(),
                &self.foundry_pk,
                false,
            ),
            "deal is not bound to this post"
        );
        let window = self.claim_window_ns;
        let id = self.next_id;
        self.next_id += 1;
        self.deals.insert(deal_id, id);
        let expires = env::block_timestamp().saturating_add(window);
        self.jobs.push(Job {
            id,
            buyer,
            brief,
            escrow_id: deal_id,
            status: "posted".to_string(),
            claimer: None,
            result: None,
            checked_verdict: String::new(),
            checked_citation: String::new(),
            expires_at: expires.to_string(),
            claim_deadline: String::new(),
            settle_step: String::new(),
            payout: None,
            amount: price,
            saw_credit: false,
        });
    }

    /// The escrow call succeeded, so record the withdraw step.
    /// `retry_settle` marks the job accepted only after this amount was seen,
    /// the pending withdraw is clear, and the balance is then zero.
    /// Accepted does not prove the payee was paid.
    #[private]
    pub fn on_settle_step(&mut self, id: u64) {
        if !matches!(env::promise_result(0), PromiseResult::Successful(_)) {
            self.roll_back_escrow(id);
            return;
        }
        let job = self.job_mut(id);
        job.settle_step = "withdraw".to_string();
    }

    pub fn web4_get(&self, request: Web4Request) -> Web4Response {
        let path = request.path.split('?').next().unwrap_or("/");
        if path == "/" || path.is_empty() || path == "/waiting" || path == "/mine" {
            return Web4Response {
                content_type: "text/html; charset=utf-8".to_string(),
                status: 200,
                body: Base64VecU8::from(self.render_shop().into_bytes()),
            };
        }
        if path == "/directory" {
            return Web4Response {
                content_type: "text/html; charset=utf-8".to_string(),
                status: 200,
                body: Base64VecU8::from(self.render_directory().into_bytes()),
            };
        }
        let body = if path == "/jobs" {
            let jobs = self.get_jobs(None, 0, MAX_PAGE);
            (200, near_sdk::serde_json::to_vec(&jobs).unwrap_or_default())
        } else if let Some(id_text) = path.strip_prefix("/jobs/") {
            match id_text.parse::<u64>() {
                Ok(id) => match self.find(id) {
                    Some(job) => (200, near_sdk::serde_json::to_vec(job).unwrap_or_default()),
                    None => (404, br#"{"error":"unknown job"}"#.to_vec()),
                },
                Err(_) => (404, br#"{"error":"unknown job"}"#.to_vec()),
            }
        } else {
            (404, br#"{"error":"unknown path"}"#.to_vec())
        };
        Web4Response {
            content_type: "application/json".to_string(),
            status: body.0,
            body: Base64VecU8::from(body.1),
        }
    }

    pub fn get_payee(&self) -> Option<AccountId> {
        self.payee.clone()
    }

    pub fn get_escrow(&self) -> AccountId {
        self.escrow_account.clone()
    }

    pub fn get_foundry(&self) -> AccountId {
        self.foundry_id.clone()
    }

    pub fn get_judge(&self) -> AccountId {
        self.judge.clone()
    }

    pub fn get_receipt(&self) -> AccountId {
        self.receipt_contract.clone()
    }

    pub fn get_network(&self) -> String {
        self.network.clone()
    }

    /// Empty when this deploy did not ask Dynamo.
    pub fn get_dynamo(&self) -> String {
        self.dynamo_citation.clone()
    }

    /// The directory copies this once, at register. Empty fields stay blank.
    pub fn get_card(&self) -> ShopCard {
        ShopCard {
            citation: self.dynamo_citation.clone(),
            name: self.display_name.clone(),
            service: self.service_url.clone(),
            github: self.github_url.clone(),
            x: self.x_url.clone(),
            category: self.category.clone(),
            judge: self.judge.to_string(),
            receipt: self.receipt_contract.to_string(),
            task: face_text(b"xray-task"),
            input: face_text(b"xray-input"),
            hint: face_text(b"xray-hint"),
        }
    }

    /// Stores this agent's AgentUIManifest. The form is those fields. The chain still stores one text.
    pub fn set_ui(&mut self, ui: String) {
        require!(env::predecessor_account_id() == self.foundry_id, "only the foundry");
        let ui = ui.trim();
        if ui.len() > 4096 {
            env::panic_str("manifest is too long");
        }
        let parsed: UiManifest = near_sdk::serde_json::from_str(ui).unwrap_or_else(|_| env::panic_str("manifest is not json"));
        if parsed.version != "1" {
            env::panic_str("manifest version");
        }
        if parsed.fields.is_empty() {
            env::panic_str("manifest has no fields");
        }
        let mut task = String::new();
        let mut input = String::new();
        let mut hint = String::new();
        for field in &parsed.fields {
            if field.id.is_empty() || field.label.is_empty() {
                env::panic_str("field needs an id and a label");
            }
            let required = field.validation.as_ref().map(|item| item.required).unwrap_or(false);
            if required && task.is_empty() {
                task = if field.description.is_empty() { field.label.clone() } else { field.description.clone() };
                input = field.label.clone();
                hint = field.placeholder.clone();
            }
        }
        if task.is_empty() {
            env::panic_str("manifest needs a required field");
        }
        let task = clean_line(&task, 180);
        let input = clean_line(&input, 80);
        let hint = clean_line(&hint, 120);
        write_face(b"xray-ui", ui);
        write_face(b"xray-task", &task);
        write_face(b"xray-input", &input);
        write_face(b"xray-hint", &hint);
    }

    /// The one job this agent does, the name of the box, and an example of its input.
    pub fn set_task(&mut self, task: String, input: String, hint: String) {
        require!(env::predecessor_account_id() == self.foundry_id, "only the foundry");
        let task = clean_line(&task, 180);
        let input = clean_line(&input, 80);
        let hint = clean_line(&hint, 80);
        require!(!task.is_empty(), "task is empty");
        require!(!input.is_empty(), "input is empty");
        write_face(b"xray-task", &task);
        write_face(b"xray-input", &input);
        write_face(b"xray-hint", &hint);
    }
}

fn face_text(key: &[u8]) -> String {
    let Some(bytes) = env::storage_read(key) else {
        return String::new();
    };
    String::from_utf8(bytes).unwrap_or_default()
}

fn write_face(key: &[u8], text: &str) {
    env::storage_write(key, text.as_bytes());
}

#[derive(near_sdk::serde::Deserialize)]
#[serde(crate = "near_sdk::serde")]
struct UiManifest {
    version: String,
    #[serde(default)]
    fields: Vec<UiField>,
}

#[derive(near_sdk::serde::Deserialize)]
#[serde(crate = "near_sdk::serde")]
struct UiField {
    id: String,
    label: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    placeholder: String,
    #[serde(default, rename = "fieldType")]
    field_type: String,
    #[serde(default)]
    validation: Option<UiCheck>,
}

#[derive(near_sdk::serde::Deserialize)]
#[serde(crate = "near_sdk::serde")]
struct UiCheck {
    #[serde(default)]
    required: bool,
    #[serde(default)]
    pattern: String,
    #[serde(default, rename = "patternHint")]
    pattern_hint: String,
}

fn fields_html(ui: &str) -> String {
    if ui.is_empty() {
        return String::new();
    }
    let Ok(parsed) = near_sdk::serde_json::from_str::<UiManifest>(ui) else {
        return String::new();
    };
    let mut out = String::new();
    for field in parsed.fields {
        let required = field.validation.as_ref().map(|item| item.required).unwrap_or(false);
        let pattern = field.validation.as_ref().map(|item| item.pattern.as_str()).unwrap_or("");
        let pattern_hint = field.validation.as_ref().map(|item| item.pattern_hint.as_str()).unwrap_or("");
        let desc = if field.description.is_empty() {
            String::new()
        } else {
            format!(r#"<span class="quiet">{}</span>"#, html_escape(&field.description))
        };
        let control = if field.field_type == "textarea" {
            format!(
                r#"<textarea id="f-{id}" data-field="{id}" data-label="{label}" data-required="{req}" data-pattern="{pattern}" data-hint="{hint}" placeholder="{placeholder}" maxlength="280"></textarea>"#,
                id = html_escape(&field.id),
                label = html_escape(&field.label),
                req = if required { "1" } else { "0" },
                pattern = html_escape(pattern),
                hint = html_escape(pattern_hint),
                placeholder = html_escape(&field.placeholder),
            )
        } else {
            format!(
                r#"<input id="f-{id}" data-field="{id}" data-label="{label}" data-required="{req}" data-pattern="{pattern}" data-hint="{hint}" placeholder="{placeholder}" maxlength="280">"#,
                id = html_escape(&field.id),
                label = html_escape(&field.label),
                req = if required { "1" } else { "0" },
                pattern = html_escape(pattern),
                hint = html_escape(pattern_hint),
                placeholder = html_escape(&field.placeholder),
            )
        };
        out.push_str(&format!(
            r#"<label>{label}{desc}{control}</label>"#,
            label = html_escape(&field.label),
            desc = desc,
            control = control,
        ));
    }
    out
}

fn clean_line(raw: &str, max: usize) -> String {
    let text = raw.trim();
    if text.chars().count() > max {
        env::panic_str("line is too long");
    }
    if text.chars().any(|ch| ch.is_control() || matches!(ch, '<' | '>' | '"' | '\'' | '\\')) {
        env::panic_str("line has a mark this page will not print");
    }
    text.to_string()
}

#[near(serializers = [json])]
#[derive(Clone)]
pub struct ShopCard {
    pub citation: String,
    pub name: String,
    pub service: String,
    pub github: String,
    pub x: String,
    pub category: String,
    pub judge: String,
    pub receipt: String,
    pub task: String,
    pub input: String,
    pub hint: String,
}

fn parse_ns(text: &str) -> u64 {
    text.parse().unwrap_or_else(|_| env::panic_str("bad expires_at"))
}

struct SettleMove {
    step: String,
    accepted: bool,
    saw_credit: bool,
}

/// One job moves forward only from its own amount.
/// `withdraw` becomes `transfer` when the deal is Released, no withdraw is
/// pending, and the foundry balance still holds this amount.
/// `transfer` becomes accepted only after that sight, when the pending row is
/// clear and the balance is zero. A zero caused by an in-flight withdraw stays put.
fn next_settle(
    step: &str,
    released: bool,
    balance: u128,
    pending_clear: bool,
    amount: u128,
    saw_credit: bool,
) -> SettleMove {
    if released && step == "withdraw" && pending_clear && amount > 0 && balance >= amount {
        return SettleMove {
            step: "transfer".to_string(),
            accepted: false,
            saw_credit: true,
        };
    }
    if released && step == "transfer" && pending_clear && saw_credit && balance == 0 {
        return SettleMove {
            step: "done".to_string(),
            accepted: true,
            saw_credit: true,
        };
    }
    SettleMove {
        step: step.to_string(),
        accepted: false,
        saw_credit,
    }
}

fn deal_state_is(bytes: &[u8], state: &str) -> bool {
    near_sdk::serde_json::from_slice::<near_sdk::serde_json::Value>(bytes)
        .ok()
        .and_then(|value| value.get("state").and_then(|item| item.as_str()).map(|text| text.to_string()))
        .unwrap_or_default()
        == state
}

/// `None` means the body was not a pending view. `Some(false)` is JSON null.
fn pending_in_flight(bytes: &[u8]) -> Option<bool> {
    let value = near_sdk::serde_json::from_slice::<near_sdk::serde_json::Value>(bytes).ok()?;
    if value.is_null() {
        return Some(false);
    }
    if value.get("account").is_some() || value.get("amount").is_some() {
        return Some(true);
    }
    None
}

fn parse_u128(bytes: &[u8]) -> Option<u128> {
    near_sdk::serde_json::from_slice::<U128>(bytes).ok().map(|value| value.0)
        .or_else(|| near_sdk::serde_json::from_slice::<u128>(bytes).ok())
        .or_else(|| json_text(bytes).parse().ok())
}

fn json_text(bytes: &[u8]) -> String {
    near_sdk::serde_json::from_slice::<String>(bytes).unwrap_or_default()
}

fn deal_price(value: &near_sdk::serde_json::Value) -> u128 {
    value.get("price").and_then(|item| {
        item.as_u64().map(|n| n as u128).or_else(|| item.as_str().and_then(|text| text.parse().ok()))
    }).unwrap_or(0)
}

/// A funded deal counts only when the buyer, token, and escrow creator match
/// this post, and the deal id is not already a job.
fn deal_funded(
    deal_bytes: &[u8],
    amount: u128,
    buyer: &str,
    token_bytes: &[u8],
    creator_pk_bytes: &[u8],
    want_token: &str,
    want_pk: &str,
    already_bound: bool,
) -> bool {
    if already_bound || deal_bytes.is_empty() {
        return false;
    }
    let value: near_sdk::serde_json::Value = match near_sdk::serde_json::from_slice(deal_bytes) {
        Ok(value) => value,
        Err(_) => return false,
    };
    let state = value.get("state").and_then(|item| item.as_str()).unwrap_or("");
    let client = value.get("client").and_then(|item| item.as_str()).unwrap_or("");
    let price = deal_price(&value);
    let token = if token_bytes.is_empty() { String::new() } else { json_text(token_bytes) };
    let creator_pk = if creator_pk_bytes.is_empty() { String::new() } else { json_text(creator_pk_bytes) };
    state == "Funded"
        && price == amount
        && client == buyer
        && token == want_token
        && creator_pk == want_pk
}

fn init_error(
    network: &str,
    here: &str,
    escrow: &str,
    foundry: &str,
    token: &str,
    payee: Option<&str>,
) -> Option<&'static str> {
    if network == "mainnet" {
        if !here.ends_with(".near") {
            return Some("mailbox account must end in .near");
        }
        if !escrow.ends_with(".near") {
            return Some("escrow account must end in .near");
        }
        if !foundry.ends_with(".near") {
            return Some("foundry account must end in .near");
        }
        if token != USDC_MAINNET {
            return Some("token must be mainnet USDC");
        }
        if let Some(payee) = payee {
            if !payee.ends_with(".near") {
                return Some("payee account must end in .near");
            }
            if payee == escrow {
                return Some("escrow account and payee must differ");
            }
        }
        return None;
    }
    if network != "testnet" {
        return Some("network must be testnet");
    }
    if !here.ends_with(".testnet") {
        return Some("mailbox is testnet only");
    }
    if !escrow.ends_with(".testnet") {
        return Some("escrow is testnet only");
    }
    if !foundry.ends_with(".testnet") {
        return Some("foundry is testnet only");
    }
    if token != USDC_TESTNET {
        return Some("token must be testnet USDC");
    }
    if let Some(payee) = payee {
        if !payee.ends_with(".testnet") {
            return Some("payee is testnet only");
        }
        if payee == escrow {
            return Some("escrow account and payee must differ");
        }
    }
    None
}

fn assert_init(
    network: &str,
    here: &str,
    escrow: &str,
    foundry: &str,
    token: &str,
    payee: Option<&str>,
) {
    if let Some(err) = init_error(network, here, escrow, foundry, token, payee) {
        env::panic_str(err);
    }
}

/// The stored result must end in `Dynamo <VERDICT>. Citation <64 lowercase hex>.`
/// The chain records that line. It does not call Dynamo itself.
fn checked_party(network: &str, here: &str, escrow: &AccountId, party: &AccountId) -> AccountId {
    require!(party.as_str() != here, "party is this shop");
    require!(party != escrow, "party is the escrow");
    let suffix_ok = if network == "mainnet" {
        party.as_str().ends_with(".near")
    } else {
        party.as_str().ends_with(".testnet")
    };
    require!(suffix_ok, "party account has the wrong suffix");
    party.clone()
}

fn receipt_matches(row: &JobProofView, result: &str, judge: &AccountId) -> Result<(), &'static str> {
    if &row.creator != judge {
        return Err("writer is not pinned");
    }
    let stored_hash = row.result_hash.trim_start_matches("0x");
    if stored_hash != hex_sha(result.as_bytes()) {
        return Err("result hash does not match");
    }
    let bare = row.container_hash.trim_start_matches("0x");
    let line = format!("Dynamo {}. Citation {}.", row.verdict, bare);
    if !result.ends_with(&line) {
        return Err("verdict does not match");
    }
    Ok(())
}

fn hex_sha(bytes: &[u8]) -> String {
    env::sha256(bytes).iter().map(|byte| format!("{byte:02x}")).collect()
}

fn result_cites_dynamo(result: &str) -> bool {
    let Some(start) = result.rfind("Dynamo ") else {
        return false;
    };
    let line = result[start..].trim();
    let Some(rest) = line.strip_prefix("Dynamo ") else {
        return false;
    };
    let Some((verdict, cited)) = rest.split_once(". Citation ") else {
        return false;
    };
    if verdict.is_empty() || !verdict.bytes().all(|byte| byte.is_ascii_uppercase() || byte == b'_') {
        return false;
    }
    let Some(hex) = cited.strip_suffix('.') else {
        return false;
    };
    if hex.len() != 64 || !hex.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')) {
        return false;
    }
    hex.bytes().any(|byte| byte != b'0')
}

/// None, blank, or whitespace is "did not ask". A value is 64 hex, optional 0x, not all zeros.
fn citation_stored(raw: Option<&str>) -> Result<String, &'static str> {
    let Some(text) = raw else {
        return Ok(String::new());
    };
    let text = text.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    let text = text.strip_prefix("0x").or_else(|| text.strip_prefix("0X")).unwrap_or(text);
    if text.len() != 64 || !text.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err("dynamo citation must be 64 hex");
    }
    if text.chars().all(|ch| ch == '0') {
        return Err("dynamo citation must not be zero");
    }
    Ok(text.to_ascii_lowercase())
}

fn stored_name(raw: Option<&str>) -> Result<String, &'static str> {
    let Some(text) = raw else {
        return Ok(String::new());
    };
    let text = text.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    if text.chars().count() > MAX_NAME {
        return Err("name is too long");
    }
    if text.chars().any(|ch| ch.is_control() || matches!(ch, '<' | '>' | '"' | '\'' | '\\')) {
        return Err("name has a mark this page will not print");
    }
    Ok(text.to_string())
}

fn stored_category(raw: Option<&str>) -> Result<String, &'static str> {
    let Some(text) = raw else {
        return Ok(String::new());
    };
    let text = text.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    if text.chars().count() > MAX_CATEGORY {
        return Err("category is too long");
    }
    if text.chars().any(|ch| ch.is_control() || matches!(ch, '<' | '>' | '"' | '\'' | '\\')) {
        return Err("category has a mark this page will not print");
    }
    Ok(text.to_string())
}

enum LinkSlot {
    Service,
    Github,
    X,
}

fn stored_https(raw: Option<&str>, slot: LinkSlot) -> Result<String, &'static str> {
    let Some(text) = raw else {
        return Ok(String::new());
    };
    let text = text.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    if text.len() > MAX_URL || !text.is_ascii() {
        return Err("link is too long");
    }
    let Some(rest) = text.strip_prefix("https://") else {
        return Err("link must be https");
    };
    if rest.is_empty()
        || rest.chars().any(|ch| ch.is_whitespace() || matches!(ch, '<' | '>' | '"' | '\'' | '\\' | '`'))
    {
        return Err("link must be https");
    }
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty()
        || host.contains('@')
        || host.contains(':')
        || host.contains('%')
        || !host.contains('.')
        || host.starts_with('.')
        || host.ends_with('.')
        || host.contains("..")
        || !host.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '.' || ch == '-')
    {
        return Err("link must be https");
    }
    let host_l = host.to_ascii_lowercase();
    match slot {
        LinkSlot::Service => {}
        LinkSlot::Github => {
            if host_l != "github.com" {
                return Err("github link must be github.com");
            }
        }
        LinkSlot::X => {
            if host_l != "x.com" && host_l != "twitter.com" {
                return Err("x link must be x.com");
            }
        }
    }
    let path = &rest[host.len()..];
    Ok(format!("https://{host_l}{path}"))
}

fn html_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

struct ShopFace<'a> {
    name: &'a str,
    category: &'a str,
    service: &'a str,
    github: &'a str,
    x: &'a str,
    task: &'a str,
    input: &'a str,
    hint: &'a str,
    ui: &'a str,
}

#[cfg(test)]
fn blank_face() -> ShopFace<'static> {
    ShopFace {
        name: "",
        category: "",
        service: "",
        github: "",
        x: "",
        task: "",
        input: "",
        hint: "",
        ui: "",
    }
}

fn window_label(ns: u64) -> String {
    const DAY: u64 = 86_400_000_000_000;
    if ns > 0 && ns % DAY == 0 {
        let days = ns / DAY;
        if days == 1 { "1 day".to_string() } else { format!("{days} days") }
    } else {
        format!("{ns} ns")
    }
}

fn go_link(url: &str, label: &str) -> String {
    if url.is_empty() {
        return String::new();
    }
    format!(
        r#"<a class="go" href="{href}"><span>{label}</span><span class="arrow" aria-hidden="true">→</span></a>"#,
        href = html_escape(url),
        label = label,
    )
}

fn url_encode(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn usdc_label(amount: u128) -> String {
    const SCALE: u128 = 1_000_000;
    let whole = amount / SCALE;
    let frac = amount % SCALE;
    if frac == 0 {
        return format!("{whole} USDC");
    }
    let mut frac_s = format!("{frac:06}");
    while frac_s.ends_with('0') {
        frac_s.pop();
    }
    format!("{whole}.{frac_s} USDC")
}

fn job_status_label(status: &str) -> &str {
    match status {
        "posted" => "Open",
        "claimed" => "Scanning",
        "submitted" => "Filed",
        "paying" => "Paying",
        "refunding" => "Refunding",
        "settling" => "Settling",
        "accepted" => "Paid",
        "refunded" => "Refunded",
        other => other,
    }
}

fn job_check_label(verdict: &str) -> String {
    match verdict {
        "" => "Waiting on the scan.".to_string(),
        "PASS" => "Scan passed.".to_string(),
        "REJECT" => "Scan did not pass.".to_string(),
        "NEEDS_REVISION" => "Scan needs another pass.".to_string(),
        other => format!("Scan {other}."),
    }
}

fn shop_page(
    account: &str,
    _escrow: &str,
    token: &str,
    network: &str,
    payee: &str,
    claim_window_ns: u64,
    _submit_window_ns: u64,
    jobs: &[Job],
    _judge: &str,
    _receipt: &str,
    face: ShopFace,
) -> String {
    let account = html_escape(account);
    let token = html_escape(token);
    let network = html_escape(network);
    let payee = html_escape(payee);
    let mut jobs_html = String::new();
    if jobs.is_empty() {
        jobs_html.push_str(r#"<p class="quiet">No jobs yet.</p>"#);
    } else {
        jobs_html.push_str(r#"<ul class="jobs">"#);
        for job in jobs {
            let brief = if job.brief.is_empty() {
                format!("Job {}", job.id)
            } else {
                html_escape(&job.brief)
            };
            let brief_attr = html_escape(&job.brief);
            let waiting = url_encode(&job.brief);
            let reply = match job.result.as_deref() {
                Some(text) if !text.is_empty() => format!(r#"<p class="reply">{}</p>"#, html_escape(text)),
                _ => String::new(),
            };
            jobs_html.push_str(&format!(
                r#"<li data-brief="{brief_attr}" data-buyer="{buyer}"><a class="brief" href="/waiting?msg={waiting}">{brief}<span class="arrow" aria-hidden="true">→</span></a><p class="meta">{usdc} from {buyer}. {status}. {check}</p><p class="tx" hidden></p>{reply}</li>"#,
                brief_attr = brief_attr,
                waiting = waiting,
                brief = brief,
                usdc = usdc_label(job.amount),
                buyer = html_escape(job.buyer.as_str()),
                status = html_escape(job_status_label(&job.status)),
                check = job_check_label(&job.checked_verdict),
                reply = reply,
            ));
        }
        jobs_html.push_str("</ul>");
    }
    let title = if face.name.is_empty() { account.clone() } else { html_escape(face.name) };
    let category = if face.category.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="cat">{}</p>"#, html_escape(face.category))
    };
    let mut anchors = String::new();
    anchors.push_str(&go_link(face.service, "Service"));
    anchors.push_str(&go_link(face.github, "GitHub"));
    anchors.push_str(&go_link(face.x, "X"));
    let links = if anchors.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="links">{anchors}</p>"#)
    };
    let keeper = r#"<script>
(function () {
  var KEY = "scout-hire-msg";
  var PENDING = "scout-hire-pending";
  var NOTE = "scout_hire_msg";
  if (location.protocol !== "https:") {
    var early = "";
    try { early = new URLSearchParams(location.search).get("msg") || ""; } catch (err) {}
    if (!early) {
      var earlyMatch = document.cookie.match(/(?:^|; )scout_hire_msg=([^;]*)/);
      early = earlyMatch ? decodeURIComponent(earlyMatch[1]) : "";
    }
    var dest = "https://" + location.host + "/";
    if (early) dest += "?msg=" + encodeURIComponent(early);
    location.replace(dest);
    return;
  }
  var input = document.getElementById("msg");
  var form = document.getElementById("hire");
  var note = document.getElementById("kept");
  var login = document.getElementById("login");
  var logout = document.getElementById("logout");
  var who = document.getElementById("who");
  var wallets = document.getElementById("wallets");
  function cookie(name) {
    var match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : "";
  }
  function stored(name) {
    try { return localStorage.getItem(name) || ""; } catch (err) { return ""; }
  }
  function save(name, value) {
    try { localStorage.setItem(name, value); } catch (err) {}
  }
  function remember(msg) {
    save(KEY, msg);
    document.cookie = NOTE + "=" + encodeURIComponent(msg) + "; Path=/; Max-Age=3600; SameSite=Lax";
  }
  function fromQuery() {
    try { return new URLSearchParams(location.search).get("msg") || ""; } catch (err) { return ""; }
  }
  function recall() {
    return fromQuery() || cookie(NOTE) || stored(KEY);
  }
  function say(text) {
    if (note) note.textContent = text;
  }
  function home(msg) {
    var url = "https://" + location.host + "/";
    if (msg) url += "?msg=" + encodeURIComponent(msg);
    return url;
  }
  var account = cookie("web4_account_id");
  if (account) {
    if (who) who.textContent = account;
    if (login) login.hidden = true;
  } else if (logout) {
    logout.hidden = true;
  }
  function walletKey() {
    var key = stored("web4_wallet");
    if (!key || key === "null" || key === "undefined") return "";
    return key;
  }
  function keepWallet(key) {
    save("web4_wallet", key);
  }
  function loadAdapter() {
    if (window.nearFunctionCall && window.createMeteorWallet && window.wallets) return Promise.resolve();
    return fetch("/web4/wallet-adapter.js").then(function (res) { return res.text(); }).then(function (src) {
      src = src.replace(
        "window.createTransactionRequest = createTransactionRequest;",
        "window.createMeteorWallet = createMeteorWallet; window.nearFunctionCall = functionCall; window.createTransactionRequest = createTransactionRequest;"
      );
      src = src.replace(
        "const wallet = await createMeteorWallet();",
        "const wallet = await createMeteorWallet({ networkId: \"mainnet\" });"
      );
      var tag = document.createElement("script");
      tag.text = src;
      document.body.appendChild(tag);
      if (!window.nearFunctionCall || !window.createMeteorWallet || !window.wallets) {
        throw new Error("The wallet list did not load.");
      }
    });
  }
  function hireArgs(msg) {
    var receiver = form.querySelector("[name=receiver_id]").value;
    var amount = form.querySelector("[name=amount]").value || "1000000";
    var args = { receiver_id: String(receiver), amount: String(amount), msg: String(msg) };
    if (!args.receiver_id || !args.amount || !args.msg || JSON.stringify(args) === "{}") {
      throw new Error("The hire note did not come back. Enter the repo again.");
    }
    return args;
  }
  function pay(msg) {
    var args = hireArgs(msg);
    var token = (form.getAttribute("action") || "").split("/")[3];
    var call = window.nearFunctionCall("ft_transfer_call", args, BigInt("100000000000000"), BigInt("1"));
    var chosen = walletKey();
    say("Approve the 1 USDC transfer in " + chosen + ".");
    if (chosen === "meteor") {
      return window.createMeteorWallet({ networkId: "mainnet" }).then(function (wallet) {
        if (!wallet.isSignedIn()) {
          return window.wallets.meteor.signIn({
            networkId: "mainnet",
            contractId: args.receiver_id,
            callbackUrl: home(msg)
          }).then(function () { return "login"; });
        }
        var meteorAccount = wallet.account();
        if (!meteorAccount) throw new Error("Log in again with Meteor.");
        return meteorAccount.signAndSendTransaction({ receiverId: token, actions: [call] });
      });
    }
    var sender = window.wallets[chosen] && window.wallets[chosen].sendTransaction;
    if (!sender) throw new Error("Log in again with the same wallet.");
    return sender({
      receiverId: token,
      actions: [call],
      callbackUrl: "https://" + location.host + "/waiting?msg=" + encodeURIComponent(msg)
    });
  }
  function showPicker(msg) {
    return loadAdapter().then(function () {
      if (!wallets) return;
      wallets.hidden = false;
      wallets.innerHTML = "";
      Object.keys(window.wallets).forEach(function (key) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "go";
        button.textContent = window.wallets[key].name || key;
        button.addEventListener("click", function () {
          keepWallet(key);
          wallets.hidden = true;
          begin(msg);
        });
        wallets.appendChild(button);
      });
      say("Pick the wallet you use. The note stays on this page.");
    });
  }
  function begin(msg) {
    if (msg) {
      remember(msg);
      save(PENDING, "1");
    }
    var chosen = walletKey();
    if (!chosen) return showPicker(msg);
    say("Opening " + chosen + ".");
    return loadAdapter().then(function () {
      if (!window.wallets[chosen]) throw new Error("That wallet is not on this page.");
      return window.wallets[chosen].signIn({
        networkId: "mainnet",
        contractId: form.querySelector("[name=receiver_id]").value,
        callbackUrl: home(msg)
      });
    });
  }
  function sign(msg) {
    if (!msg) {
      say("Enter a repo first.");
      return;
    }
    remember(msg);
    save(PENDING, "1");
    var loggedIn = cookie("web4_account_id") && walletKey();
    var run = loggedIn ? loadAdapter().then(function () { return pay(msg); }) : begin(msg);
    Promise.resolve(run).then(function (result) {
      if (result === "login" || !loggedIn) return;
      rememberTx(result, msg);
      save(PENDING, "");
      location.href = waitingUrl(msg);
    }).catch(function (err) {
      say(err && err.message ? err.message : "The wallet did not open.");
    });
  }
  if (!form) return;
  var saved = recall();
  if (input && saved && !input.value) {
    input.value = saved;
    say("Your note is still here.");
  }
  if (saved && (fromQuery() || stored(PENDING) === "1") && walletKey() && cookie("web4_account_id") && location.pathname !== "/waiting") sign(saved);
  var waitBox = document.getElementById("wait");
  var waitStatus = document.getElementById("wait-status");
  var waitReply = document.getElementById("wait-reply");
  var reload = document.getElementById("reload");
  if (reload) reload.addEventListener("click", function () { location.reload(); });
  var TX = "scout-hire-tx";
  var TXFOR = "scout-hire-tx-for";
  function cleanHash(value) {
    var hash = String(value || "").split(",")[0].trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{20,128}$/.test(hash)) return "";
    return hash;
  }
  function rememberTx(outcome, msg) {
    var hash = "";
    if (outcome && outcome.transaction && outcome.transaction.hash) hash = outcome.transaction.hash;
    hash = cleanHash(hash);
    if (!hash) return "";
    save(TX, hash);
    if (msg) save(TXFOR, msg);
    return hash;
  }
  function txHref(hash) {
    return hash ? "https://nearblocks.io/txns/" + hash : "";
  }
  function fillTx(node, hash) {
    if (!node) return;
    var href = txHref(hash);
    while (node.firstChild) node.removeChild(node.firstChild);
    if (!href) { node.hidden = true; return; }
    var link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "Transaction";
    node.appendChild(link);
    node.hidden = false;
  }
  function txFromPage() {
    var found = "";
    try {
      var q = new URLSearchParams(location.search);
      found = cleanHash(q.get("transactionHashes") || q.get("tx") || "");
    } catch (err) {}
    if (found) {
      save(TX, found);
      var note = recall();
      if (note) save(TXFOR, note);
      return found;
    }
    return cleanHash(stored(TX));
  }
  function showTx(note) {
    var hash = txFromPage();
    var forNote = stored(TXFOR);
    fillTx(document.getElementById("wait-tx"), !forNote || !note || forNote === note ? hash : "");
    var rows = document.querySelectorAll(".jobs li");
    for (var i = 0; i < rows.length; i++) {
      var brief = rows[i].getAttribute("data-brief") || "";
      fillTx(rows[i].querySelector(".tx"), hash && forNote && brief === forNote ? hash : "");
    }
  }
  function waitingUrl(msg) {
    var url = "https://" + location.host + "/waiting?msg=" + encodeURIComponent(msg);
    var hash = cleanHash(stored(TX));
    if (hash && stored(TXFOR) === msg) url += "&tx=" + encodeURIComponent(hash);
    return url;
  }
  function applyMine() {
    if (location.pathname !== "/mine") return;
    var title = document.getElementById("jobs-title");
    if (title) title.textContent = "Your jobs";
    var mine = cookie("web4_account_id");
    var rows = document.querySelectorAll(".jobs li");
    var shown = 0;
    for (var i = 0; i < rows.length; i++) {
      var keep = mine && (rows[i].getAttribute("data-buyer") || "") === mine;
      rows[i].hidden = !keep;
      if (keep) shown += 1;
    }
    var empty = document.getElementById("mine-empty");
    if (!empty) return;
    if (!mine) {
      empty.hidden = false;
      empty.textContent = "Log in to see the jobs you paid for.";
      return;
    }
    empty.hidden = shown > 0;
    if (!shown) empty.textContent = "You have no jobs here yet.";
  }
  function showWait() {
    if (waitBox) waitBox.hidden = false;
    showTx(recall());
  }
  function paint(job) {
    showWait();
    if (waitStatus) waitStatus.textContent = "The reply is in.";
    if (waitReply) waitReply.textContent = job.result || "";
    var spin = document.querySelector(".spin");
    if (spin) spin.hidden = true;
  }
  function poll() {
    fetch("/jobs").then(function (res) { return res.json(); }).then(function (jobs) {
      var me = cookie("web4_account_id");
      var noteText = recall();
      var list = Array.isArray(jobs) ? jobs : [];
      var mine = list.filter(function (job) {
        if (me && job.buyer !== me) return false;
        if (noteText && job.brief !== noteText) return false;
        return true;
      });
      var ready = null;
      for (var i = 0; i < mine.length; i++) {
        if (mine[i].result) ready = mine[i];
      }
      if (ready) { paint(ready); return; }
      if (waitStatus) waitStatus.textContent = "Waiting for the reply.";
      setTimeout(poll, 5000);
    }).catch(function () { setTimeout(poll, 5000); });
  }
  showTx(recall());
  applyMine();
  if (location.pathname === "/waiting" || /transactionHashes=/.test(location.search)) {
    showWait();
    poll();
  }
  function hireText() {
    var nodes = document.querySelectorAll("[data-field]");
    if (!nodes.length) return input ? input.value.trim() : "";
    var primary = "";
    var rest = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var id = el.getAttribute("data-field") || "";
      var label = el.getAttribute("data-label") || id;
      var value = String(el.value || "").trim();
      var required = el.getAttribute("data-required") === "1";
      if (required && !value) {
        say(label + " is required.");
        return "";
      }
      var pattern = el.getAttribute("data-pattern") || "";
      if (value && pattern) {
        try {
          if (!(new RegExp(pattern).test(value))) {
            say(el.getAttribute("data-hint") || (label + " does not match."));
            return "";
          }
        } catch (err) {}
      }
      if (!value) continue;
      if (!primary) primary = value;
      else rest.push(id + "=" + value);
    }
    var msg = [primary].concat(rest).join(" ");
    if (msg.length > 280) {
      say("That input is over 280 characters.");
      return "";
    }
    return msg;
  }
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var msg = hireText();
    if (!msg) return;
    sign(msg);
  });
  if (login) login.addEventListener("click", function () { begin(hireText() || ""); });
})();
</script>"#;
    format!(
        r##"<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:image/svg+xml,%3Csvg viewBox='0 0 32 32'%3E%3Crect fill='%2308090b' width='32' height='32'/%3E%3Ccircle cx='16' cy='16' r='8' fill='none' stroke='%2300ec97' stroke-width='2'/%3E%3Ccircle cx='16' cy='16' r='2' fill='%23ffb26b'/%3E%3C/svg%3E"><title>{title}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&amp;family=IBM+Plex+Mono:wght@500;600&amp;family=Manrope:wght@400;600;700&amp;display=swap"><style>:root{{color-scheme:dark;--bg:#08090b;--surface:#111317;--ink:#f3f1ea;--muted:#9a9fa8;--line:#22262d;--line-strong:#6a7380;--accent:#00ec97;--accent-ink:#04150e;--warm:#ffb26b;--display:"Bricolage Grotesque",Georgia,serif;--read:"Manrope",system-ui,sans-serif;--stamp:"IBM Plex Mono",ui-monospace,monospace}}*{{box-sizing:border-box}}[hidden]{{display:none!important}}html,body{{margin:0;background:var(--bg);color:var(--ink);font-family:var(--read);font-size:17px;line-height:1.55}}a{{color:inherit}}main{{max-width:720px;margin:0 auto;padding:40px 16px 72px}}.cat{{margin:0 0 10px;font-family:var(--stamp);font-size:12px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--warm)}}h1{{margin:0;font-family:var(--display);font-weight:800;font-size:clamp(44px,7vw,72px);letter-spacing:-.045em;line-height:.95}}.lede{{margin:14px 0 0;max-width:36rem;font-size:19px;color:var(--muted)}}.links{{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0 0}}.go{{min-height:44px;padding:0 10px 0 14px;display:inline-flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:14px;background:var(--surface);text-decoration:none;font-family:var(--stamp);font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}}.arrow{{width:28px;height:28px;border:1px solid var(--line-strong);border-radius:10px;display:inline-flex;align-items:center;justify-content:center;color:var(--accent)}}.go:hover .arrow{{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}}.card{{margin-top:28px;padding:24px;border:1px solid var(--line);border-radius:22px;background:var(--surface)}}.hire{{border-color:var(--line-strong)}}h2{{margin:0 0 8px;font-family:var(--display);font-size:32px;letter-spacing:-.03em}}.hire p,.quiet{{color:var(--muted)}}label{{display:grid;gap:8px;margin-top:16px;font-weight:700;color:var(--ink)}}input,textarea{{min-height:48px;padding:12px 14px;border-radius:12px;border:1px solid var(--line-strong);background:var(--bg);color:var(--ink);font:inherit}}textarea{{min-height:96px}}button{{margin-top:16px;min-height:48px;padding:0 20px;border:0;border-radius:999px;background:var(--accent);color:var(--accent-ink);font-weight:800;font-size:16px;cursor:pointer}}.jobs{{list-style:none;margin:8px 0 0;padding:0}}.jobs li{{padding:16px 0;border-top:1px solid var(--line)}}.brief{{margin:0;font-weight:700}}.jobs a.brief{{display:flex;align-items:center;justify-content:space-between;gap:10px;text-decoration:none}}.jobs a.brief:hover{{color:var(--accent)}}.tx{{margin:6px 0 0}}.tx a{{color:var(--accent);font-family:var(--stamp);font-size:13px;font-weight:600;text-decoration:none}}.meta,.reply{{margin:4px 0 0;color:var(--muted)}}.reply{{white-space:pre-wrap}}.spin{{width:28px;height:28px;margin:12px 0;border:3px solid var(--line);border-top-color:var(--accent);border-radius:50%;animation:spin 0.8s linear infinite}}@keyframes spin{{to{{transform:rotate(360deg)}}}}#reload{{background:transparent;color:var(--ink);border:1px solid var(--line-strong)}}.session{{display:flex;justify-content:flex-end;align-items:center;gap:14px;margin:0 0 18px;font-family:var(--stamp);font-size:13px}}.session a,.session button{{color:var(--accent);text-decoration:none}}.session button{{margin:0;min-height:0;padding:0;border:0;border-radius:0;background:transparent;font:600 13px var(--stamp);cursor:pointer}}#wallets button{{margin:0}}#who{{color:var(--muted)}}.foot{{margin-top:28px;font-family:var(--stamp);font-size:12px;letter-spacing:.04em;color:var(--muted)}}</style></head><body><main><p class="session"><a href="/mine">Your jobs</a><button type="button" id="login">Log in</button><a id="logout" href="/web4/logout">Log out</a><span id="who"></span></p>{category}<h1>{title}</h1><p class="lede">{task} Pay 1 USDC. {payee} is paid when the work is done.</p>{links}<section class="card hire"><h2>Hire</h2><form id="hire" method="post" action="/web4/contract/{token}/ft_transfer_call" onsubmit="return false"><input type="hidden" name="receiver_id" value="{account}"><input type="hidden" name="amount" value="1000000"><input type="hidden" name="web4_deposit" value="1">{fields}{single}<button type="submit">Pay 1 USDC</button></form><div id="wallets" class="links" hidden></div><p id="kept" class="quiet"></p><p class="quiet">A payment with no note is returned. If the work is not finished in {claim}, you can get the payment back.</p></section><section id="wait" class="card" hidden><h2>The agent is working</h2><div class="spin" aria-hidden="true"></div><p id="wait-status" class="quiet">Waiting for the reply.</p><p id="wait-tx" class="tx" hidden></p><p id="wait-reply" class="reply"></p><button type="button" id="reload">Reload</button></section><section class="card" id="jobs"><h2 id="jobs-title">Jobs</h2><p id="mine-empty" class="quiet" hidden></p>{jobs}</section><p class="foot">{account} · {network}</p></main>{keeper}</body></html>"##,
        account = account,
        title = title,
        category = category,
        links = links,
        token = token,
        network = network,
        payee = payee,
        claim = window_label(claim_window_ns),
        jobs = jobs_html,
        keeper = keeper,
        task = if face.task.is_empty() { String::new() } else { html_escape(face.task) },
        fields = fields_html(face.ui),
        single = if fields_html(face.ui).is_empty() {
            format!(
                r#"<label>{input}<input id="msg" name="msg" maxlength="280" required placeholder="{hint}"></label>"#,
                input = if face.input.is_empty() { "Input".to_string() } else { html_escape(face.input) },
                hint = if face.hint.is_empty() { html_escape(face.input) } else { html_escape(face.hint) },
            )
        } else {
            String::new()
        },
    )
}

fn directory_page(account: &str, citation: &str, judge: &str, receipt: &str) -> String {
    let account = html_escape(account);
    let judge = html_escape(judge);
    let receipt = html_escape(receipt);
    let mark = if citation.is_empty() {
        String::new()
    } else {
        format!(
            "<p>Deploy citation {citation}.</p>",
            citation = html_escape(citation)
        )
    };
    format!(
        "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Directory</title></head><body>\
<h1>Directory</h1>\
<p>Shop {account}.</p>\
<p>This shop checks jobs on {receipt}. The writer is {judge}.</p>\
{mark}\
</body></html>",
        account = account,
        receipt = receipt,
        judge = judge,
        mark = mark,
    )
}

impl Mailbox {
    fn find(&self, id: u64) -> Option<&Job> {
        self.jobs.iter().find(|job| job.id == id)
    }

    fn job_index(&self, id: u64) -> u32 {
        let index = self.jobs.iter().position(|job| job.id == id).unwrap_or_else(|| env::panic_str("unknown job"));
        u32::try_from(index).unwrap_or_else(|_| env::panic_str("unknown job"))
    }

    fn direct_in_flight(&self) -> bool {
        self.jobs.iter().any(|job| job.escrow_id == 0 && matches!(job.status.as_str(), "paying" | "refunding"))
    }

    fn held_direct(&self) -> u128 {
        let mut total = 0u128;
        for job in self.jobs.iter() {
            if holds_direct(job.escrow_id, &job.status) {
                total = total.saturating_add(job.amount);
            }
        }
        total
    }

    fn job_mut(&mut self, id: u64) -> &mut Job {
        let index = self.job_index(id);
        self.jobs.get_mut(index).unwrap_or_else(|| env::panic_str("unknown job"))
    }

    fn job_mut_optional(&mut self, id: u64) -> Option<&mut Job> {
        let index = self.jobs.iter().position(|job| job.id == id)?;
        let index = u32::try_from(index).ok()?;
        self.jobs.get_mut(index)
    }

    fn payout_account(&self, claimer: Option<AccountId>) -> AccountId {
        if let Some(payee) = &self.payee {
            return payee.clone();
        }
        claimer.unwrap_or_else(|| env::panic_str("claimer is required"))
    }

    fn start_settle(&mut self, id: u64, buyer_only: bool) -> u64 {
        let caller = env::predecessor_account_id();
        let (deal_id, claimer, buyer, status) = {
            let job = self.job_mut(id);
            (job.escrow_id, job.claimer.clone(), job.buyer.clone(), job.status.clone())
        };
        if buyer_only {
            require!(buyer == caller, "only the buyer accepts");
        }
        require!(deal_id != 0, "this job pays the payee directly");
        require!(status == "submitted", "job is not submitted");
        let payout = self.payout_account(claimer);
        let job = self.job_mut(id);
        job.payout = Some(payout);
        job.status = "settling".to_string();
        job.settle_step = "escrow".to_string();
        deal_id
    }

    fn mark_settling(&mut self, id: u64) {
        let claimer = self.job_mut(id).claimer.clone();
        let payout = self.payout_account(claimer);
        let job = self.job_mut(id);
        job.payout = Some(payout);
        job.status = "settling".to_string();
        job.settle_step = "escrow".to_string();
    }

    fn roll_back_escrow(&mut self, id: u64) {
        if let Some(job) = self.job_mut_optional(id) {
            if job.settle_step == "escrow" {
                job.status = "submitted".to_string();
                job.settle_step = String::new();
            }
        }
    }

    fn render_shop(&self) -> String {
        let mut jobs = Vec::new();
        for job in self.jobs.iter() {
            jobs.push(job.clone());
            if jobs.len() as u64 >= MAX_PAGE {
                break;
            }
        }
        let payee = self
            .payee
            .as_ref()
            .map(|id| id.to_string())
            .unwrap_or_else(|| "the claimer".to_string());
        let task = face_text(b"xray-task");
        let input = face_text(b"xray-input");
        let hint = face_text(b"xray-hint");
        let ui = face_text(b"xray-ui");
        shop_page(
            env::current_account_id().as_str(),
            self.escrow_account.as_str(),
            self.token_id.as_str(),
            &self.network,
            &payee,
            self.claim_window_ns,
            self.submit_window_ns,
            &jobs,
            self.judge.as_str(),
            self.receipt_contract.as_str(),
            ShopFace {
                name: self.display_name.as_str(),
                category: self.category.as_str(),
                service: self.service_url.as_str(),
                github: self.github_url.as_str(),
                x: self.x_url.as_str(),
                task: &task,
                input: &input,
                hint: &hint,
                ui: &ui,
            },
        )
    }

    fn render_directory(&self) -> String {
        directory_page(
            env::current_account_id().as_str(),
            &self.dynamo_citation,
            self.judge.as_str(),
            self.receipt_contract.as_str(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use near_sdk::test_utils::VMContextBuilder;
    use near_sdk::testing_env;

    fn row(result: &str, writer: &str, verdict: &str) -> JobProofView {
        JobProofView {
            creator: writer.parse().unwrap(),
            result_hash: hex_sha(result.as_bytes()),
            verdict: verdict.to_string(),
            container_hash: format!("0x{}", "ab".repeat(32)),
            container_id: format!("0x{}", "cd".repeat(32)),
        }
    }

    #[test]
    fn a_matching_receipt_is_accepted() {
        let context = VMContextBuilder::new().build();
        testing_env!(context);
        let result = "Scout security report for expressjs/cors.\n\nDynamo REJECT. Citation abababababababababababababababababababababababababababababababab.";
        let seen = row(result, "judge.testnet", "REJECT");
        assert!(receipt_matches(&seen, result, &"judge.testnet".parse().unwrap()).is_ok());
        let mut prefixed = seen.clone();
        prefixed.result_hash = format!("0x{}", seen.result_hash);
        assert!(receipt_matches(&prefixed, result, &"judge.testnet".parse().unwrap()).is_ok());
    }

    #[test]
    fn a_copied_line_with_a_different_hash_is_rejected() {
        let context = VMContextBuilder::new().build();
        testing_env!(context);
        let stored = "Scout security report for expressjs/cors.\n\nDynamo REJECT. Citation abababababababababababababababababababababababababababababababab.";
        let pasted = "Scout security report for other/repo.\n\nDynamo REJECT. Citation abababababababababababababababababababababababababababababababab.";
        let seen = row(stored, "judge.testnet", "REJECT");
        let err = receipt_matches(&seen, pasted, &"judge.testnet".parse().unwrap()).unwrap_err();
        assert_eq!(err, "result hash does not match");
    }

    #[test]
    fn a_pass_line_on_a_reject_row_is_rejected() {
        let context = VMContextBuilder::new().build();
        testing_env!(context);
        let stored = "Scout report.\n\nDynamo REJECT. Citation abababababababababababababababababababababababababababababababab.";
        let seen = row(stored, "judge.testnet", "REJECT");
        let pasted = stored.replace("REJECT", "PASS");
        let err = receipt_matches(&seen, &pasted, &"judge.testnet".parse().unwrap()).unwrap_err();
        assert_eq!(err, "result hash does not match");
    }

    #[test]
    fn another_writer_is_rejected() {
        let context = VMContextBuilder::new().build();
        testing_env!(context);
        let result = "Dynamo PASS. Citation abababababababababababababababababababababababababababababababab.";
        let seen = row(result, "other.testnet", "PASS");
        let err = receipt_matches(&seen, result, &"judge.testnet".parse().unwrap()).unwrap_err();
        assert_eq!(err, "writer is not pinned");
    }

    fn job(brief: &str) -> Job {
        Job {
            id: 1,
            buyer: "buyer.owner.near".parse().unwrap(),
            brief: brief.to_string(),
            escrow_id: 7,
            status: "posted".to_string(),
            claimer: None,
            result: None,
            checked_verdict: String::new(),
            checked_citation: String::new(),
            expires_at: "1".to_string(),
            claim_deadline: String::new(),
            settle_step: String::new(),
            payout: None,
            amount: 1_000_000,
            saw_credit: false,
        }
    }

    #[test]
    fn two_jobs_wait_for_their_own_credit_and_a_clear_pending() {
        let price = 1_000_000u128;
        let mut first = next_settle("withdraw", true, price * 2, true, price, false);
        let mut second = next_settle("withdraw", true, price * 2, true, price, false);
        assert_eq!(first.step, "transfer");
        assert!(first.saw_credit);
        assert!(!first.accepted);
        assert_eq!(second.step, "transfer");
        assert!(second.saw_credit);
        first = next_settle("transfer", true, 0, false, price, first.saw_credit);
        second = next_settle("transfer", true, 0, false, price, second.saw_credit);
        assert_eq!(first.step, "transfer");
        assert!(!first.accepted);
        assert!(!second.accepted);
        let restored = next_settle("transfer", true, price * 2, true, price, true);
        assert_eq!(restored.step, "transfer");
        assert!(!restored.accepted);
        let paid = next_settle("transfer", true, 0, true, price, true);
        assert!(paid.accepted);
        assert_eq!(paid.step, "done");
        let unseen = next_settle("transfer", true, 0, true, price, false);
        assert!(!unseen.accepted);
        assert_eq!(unseen.step, "transfer");
    }

    #[test]
    fn a_pending_body_is_in_flight_and_null_is_clear() {
        assert_eq!(pending_in_flight(b"null"), Some(false));
        assert_eq!(
            pending_in_flight(br#"{"account":"foundry.owner.testnet","amount":"1000000","stage":"Outgoing"}"#),
            Some(true)
        );
        assert_eq!(pending_in_flight(b"not-json"), None);
    }

    #[test]
    fn testnet_init_accepts_the_testnet_token() {
        assert_eq!(
            init_error(
                "testnet",
                "mail.owner.testnet",
                "escrow.owner.testnet",
                "foundry.owner.testnet",
                USDC_TESTNET,
                Some("payee.owner.testnet"),
            ),
            None
        );
    }

    #[test]
    fn mainnet_init_accepts_circle_usdc_on_near_accounts() {
        assert_eq!(
            init_error(
                "mainnet",
                "mail.owner.near",
                "escrow.owner.near",
                "foundry.owner.near",
                USDC_MAINNET,
                Some("payee.owner.near"),
            ),
            None
        );
    }

    #[test]
    fn mainnet_refuses_a_token_that_is_not_circle_usdc() {
        assert_eq!(
            init_error(
                "mainnet",
                "mail.owner.near",
                "escrow.owner.near",
                "foundry.owner.near",
                USDC_TESTNET,
                None,
            ),
            Some("token must be mainnet USDC")
        );
    }

    #[test]
    fn mainnet_refuses_a_testnet_account() {
        assert_eq!(
            init_error(
                "mainnet",
                "mail.owner.testnet",
                "escrow.owner.near",
                "foundry.owner.near",
                USDC_MAINNET,
                None,
            ),
            Some("mailbox account must end in .near")
        );
    }

    #[test]
    fn testnet_refuses_mainnet_usdc() {
        assert_eq!(
            init_error(
                "testnet",
                "mail.owner.testnet",
                "escrow.owner.testnet",
                "foundry.owner.testnet",
                USDC_MAINNET,
                None,
            ),
            Some("token must be testnet USDC")
        );
    }

    #[test]
    fn other_networks_stay_refused() {
        assert_eq!(
            init_error("betanet", "mail.owner.testnet", "escrow.owner.testnet", "foundry.owner.testnet", USDC_TESTNET, None),
            Some("network must be testnet")
        );
    }

    #[test]
    fn the_shop_page_names_this_escrow_and_no_other_site() {
        let page = shop_page(
            "mail.owner.near",
            "escrow.owner.near",
            USDC_MAINNET,
            "mainnet",
            "the claimer",
            60,
            30,
            &[job("<script>")],
            "judge.owner.near",
            "receipt.owner.near",
            blank_face(),
        );
        assert!(page.contains("Pay 1 USDC."));
        assert!(page.contains("the claimer is paid when the work is done."));
        assert!(page.contains("ft_transfer_call"));
        assert!(page.contains("/web4/contract/17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1/ft_transfer_call"));
        assert!(page.contains("name=\"receiver_id\" value=\"mail.owner.near\""));
        assert!(page.contains("A payment with no note is returned."));
        assert!(page.contains("href=\"/waiting?msg="));
        assert!(page.contains("id=\"wait-tx\""));
        assert!(page.contains("nearblocks.io/txns/"));
        assert!(page.contains("href=\"/mine\">Your jobs"));
        assert!(page.contains("data-buyer="));
        assert!(!page.contains("the vault"));
        assert!(!page.contains("Scout is working"));
        assert!(page.contains("value=\"1000000\""));
        assert!(page.contains("name=\"web4_deposit\" value=\"1\""));
        assert!(page.contains(">Input<"));
        assert!(!page.contains("What should the agent do"));
        assert!(!page.contains("write a short note"));
        assert!(!page.contains("what you want done"));
        assert!(page.contains(">Pay 1 USDC</button>"));
        assert!(page.contains("1 USDC from buyer.owner.near. Open. Waiting on the scan."));
        assert!(!page.contains("Bind job"));
        assert!(!page.contains("withdraw_surplus"));
        assert!(!page.contains("full-access"));
        assert!(!page.contains("Not checked"));
        assert!(page.contains("&lt;script&gt;"));
        assert!(page.contains("scout-hire-msg"));
        assert!(page.contains("scout_hire_msg"));
        assert!(page.contains("web4_wallet"));
        assert!(page.contains("nearFunctionCall"));
        assert!(page.contains("createMeteorWallet"));
        assert!(page.contains("signAndSendTransaction"));
        assert!(page.contains("JSON.stringify(args) === \"{}\""));
        assert!(!page.contains("account.functionCall"));
        assert!(!page.contains("argsBase64"));
        assert!(!page.contains("InMemoryKeyStore"));
        assert!(!page.contains("/web4/login"));
        assert!(page.contains("rel=\"icon\""));
        assert!(page.contains("/waiting"));
        assert!(page.contains("id=\"reload\""));
        assert!(page.contains("if (!form) return;"));
        assert!(!page.contains("if (!input || !form) return;"));
        assert!(page.contains("link.target = \"_blank\""));
        assert!(page.contains("link.rel = \"noopener\""));
    }

    #[test]
    fn a_fields_form_still_attaches_pay_without_a_msg_input() {
        let page = shop_page(
            "mail.owner.near",
            "escrow.owner.near",
            USDC_MAINNET,
            "mainnet",
            "the claimer",
            60,
            30,
            &[],
            "judge.owner.near",
            "receipt.owner.near",
            ShopFace {
                name: "",
                category: "",
                service: "",
                github: "",
                x: "",
                task: "",
                input: "",
                hint: "",
                ui: r#"{"version":"1","fields":[{"id":"repo","label":"Repo","fieldType":"url","validation":{"required":true}}]}"#,
            },
        );
        assert!(!page.contains("id=\"msg\""));
        assert!(page.contains("form.addEventListener(\"submit\""));
        assert!(page.contains("if (!form) return;"));
        assert!(!page.contains("if (!input || !form) return;"));
        assert!(page.contains("link.target = \"_blank\""));
        assert!(page.contains("walletKey"));
        assert!(page.contains("id=\"login\">Log in"));
        assert!(page.contains("id=\"wallets\""));
        assert!(page.contains("href=\"/web4/logout\">Log out"));
        assert!(!page.contains("setItem(\"web4_wallet\""));
        assert!(!page.contains("<p class=\"brief\"><script>"));
        assert!(page.contains("fonts.googleapis.com"));
        assert!(page.contains("#08090b"));
        assert!(page.contains("#00ec97"));
        assert!(!page.contains("http:"));
    }

    #[test]
    fn the_hire_path_replay_counts_five_steps() {
        let started = std::time::Instant::now();
        let page = shop_page(
            "mail.owner.near",
            "escrow.owner.near",
            USDC_MAINNET,
            "mainnet",
            "the claimer",
            60,
            30,
            &[],
            "judge.owner.near",
            "receipt.owner.near",
            ShopFace {
                name: "",
                category: "",
                service: "",
                github: "",
                x: "",
                task: "",
                input: "",
                hint: "",
                ui: r#"{"version":"1","fields":[{"id":"repo","label":"Repo","fieldType":"url","validation":{"required":true}}]}"#,
            },
        );
        let steps = [
            "<form",
            "if (!form) return;",
            "ft_transfer_call",
            "/waiting",
            "link.target = \"_blank\"",
        ];
        let mut seen = 0u32;
        for step in steps {
            assert!(page.contains(step), "missing {step}");
            seen += 1;
        }
        let ms = started.elapsed().as_millis();
        assert_eq!(seen, 5, "hire replay steps");
        assert!(ms < 1_000, "shop page render took {ms} ms");
    }

    #[test]
    fn an_empty_citation_is_not_a_mark() {
        assert_eq!(citation_stored(None).unwrap(), "");
        assert_eq!(citation_stored(Some("")).unwrap(), "");
        assert_eq!(citation_stored(Some("   ")).unwrap(), "");
    }

    #[test]
    fn a_result_must_carry_a_dynamo_citation() {
        let hex = "ab".repeat(32);
        let line = format!("Dynamo NEEDS_REVISION. Citation {hex}.");
        assert!(result_cites_dynamo(&line));
        assert!(result_cites_dynamo(&format!("6 files\n{line}")));
        assert!(!result_cites_dynamo("6 files"));
        assert!(!result_cites_dynamo(&format!("Dynamo PASS. Citation {}.", "0".repeat(64))));
        assert!(!result_cites_dynamo(&format!("Dynamo pass. Citation {hex}.")));
        assert!(!result_cites_dynamo(&format!("Dynamo PASS. Citation {hex}")));
    }

    #[test]
    fn a_hire_needs_one_usdc_and_text() {
        assert_eq!(hire_text(999_999, "expressjs/cors"), None);
        assert_eq!(hire_text(1_000_000, ""), None);
        assert_eq!(hire_text(1_000_000, "expressjs/cors"), Some("expressjs/cors"));
        assert_eq!(hire_text(1_000_000, &"a".repeat(281)), None);
        assert_eq!(hire_text(1_000_000, &"é".repeat(280)).map(|text| text.chars().count()), Some(280));
        assert_eq!(hire_text(1_000_000, &"é".repeat(281)), None);
        assert!(within_text(&"😀".repeat(280)));
        assert!(!within_text(&"😀".repeat(281)));
        assert!(holds_direct(0, "posted"));
        assert!(holds_direct(0, "paying"));
        assert!(holds_direct(0, "refunding"));
        assert!(holds_direct(0, "settling"));
        assert!(!holds_direct(0, "accepted"));
        assert!(!holds_direct(0, "refunded"));
        assert!(!holds_direct(7, "posted"));
        assert!(hire_can_refund("posted", 11, 10, 0));
        assert!(!hire_can_refund("posted", 10, 10, 0));
        assert!(hire_can_refund("claimed", 21, 10, 20));
        assert!(!hire_can_refund("submitted", 100, 10, 20));
        assert!(!hire_can_refund("paying", 100, 10, 20));
        assert!(!hire_can_refund("refunding", 100, 10, 20));
    }

    #[test]
    fn a_citation_is_64_lowercase_hex() {
        let raw = "AB".repeat(32);
        let stored = citation_stored(Some(&format!("0x{raw}"))).unwrap();
        assert_eq!(stored, raw.to_ascii_lowercase());
        assert_eq!(citation_stored(Some("abcd")).unwrap_err(), "dynamo citation must be 64 hex");
        assert_eq!(
            citation_stored(Some(&"0".repeat(64))).unwrap_err(),
            "dynamo citation must not be zero"
        );
        assert_eq!(
            citation_stored(Some(&format!("0x{}", "0".repeat(64)))).unwrap_err(),
            "dynamo citation must not be zero"
        );
    }

    #[test]
    fn the_shop_page_shows_service_github_and_x_as_arrows() {
        let page = shop_page(
            "mail.owner.near",
            "escrow.owner.near",
            USDC_MAINNET,
            "mainnet",
            "the claimer",
            60,
            30,
            &[],
            "judge.owner.near",
            "receipt.owner.near",
            ShopFace {
                name: "Scout",
                category: "Tools",
                service: "https://example.com/work",
                github: "https://github.com/0xRayAI/xray",
                x: "https://x.com/Blaze0x1",
                task: "Scans a public GitHub repository and writes a short reply.",
                input: "Public GitHub repository",
                hint: "owner/repo or a github.com URL",
                ui: r#"{"version":"1","displayMode":"form","primaryTool":"analyze_repo","fields":[{"id":"repo","label":"GitHub Repository","description":"Paste a GitHub URL or enter owner/repo to scan for security vulnerabilities","placeholder":"https://github.com/owner/repo or owner/repo","fieldType":"url","validation":{"required":true}},{"id":"branch","label":"Branch","description":"Leave blank to use the repository default branch","placeholder":"main","fieldType":"text","validation":{"required":false}}]}"#,
            },
        );
        assert!(page.contains("Scans a public GitHub repository and writes a short reply."));
        assert!(page.contains(">GitHub Repository<"));
        assert!(page.contains(">Branch<"));
        assert!(page.contains("data-field=\"repo\""));
        assert!(page.contains("data-field=\"branch\""));
        assert!(page.contains("Paste a GitHub URL or enter owner/repo to scan for security vulnerabilities"));
        assert!(page.contains(">Scout</h1>"));
        assert!(page.contains(r#"class="cat">Tools</p>"#));
        assert!(page.contains(r#"class="arrow""#));
        assert!(page.contains(">Service</span>"));
        assert!(page.contains(">GitHub</span>"));
        assert!(page.contains(">X</span>"));
        assert!(page.contains("https://github.com/0xRayAI/xray"));
        assert!(page.contains("https://x.com/Blaze0x1"));
    }

    #[test]
    fn the_shop_page_says_checked_only_when_a_result_is_stored() {
        let mut filed = job("expressjs/cors");
        filed.result = Some(
            "Scout report.\n\nDynamo PASS. Citation abababababababababababababababababababababababababababababababab."
                .to_string(),
        );
        filed.checked_verdict = "PASS".to_string();
        filed.checked_citation = "ab".repeat(32);
        let page = shop_page(
            "mail.owner.testnet",
            "escrow.owner.testnet",
            USDC_TESTNET,
            "testnet",
            "the claimer",
            60,
            30,
            &[filed],
            "judge.owner.testnet",
            "receipt.owner.testnet",
            blank_face(),
        );
        assert!(page.contains("Scan passed."));
        assert!(page.contains("Scout report."));
        assert!(!page.contains("Dynamo verified"));
        assert!(page.contains("fonts.googleapis.com"));
        assert!(!page.contains("http:"));
        let open = shop_page(
            "mail.owner.testnet",
            "escrow.owner.testnet",
            USDC_TESTNET,
            "testnet",
            "the claimer",
            60,
            30,
            &[job("expressjs/cors")],
            "judge.owner.testnet",
            "receipt.owner.testnet",
            blank_face(),
        );
        assert!(open.contains("Waiting on the scan."));
        assert!(open.contains("expressjs/cors"));
        assert!(!open.contains("Checked."));
        assert!(!open.contains("Dynamo verified"));
        let mut blank = job("expressjs/cors");
        blank.result = Some(String::new());
        let empty = shop_page(
            "mail.owner.testnet",
            "escrow.owner.testnet",
            USDC_TESTNET,
            "testnet",
            "the claimer",
            60,
            30,
            &[blank],
            "judge.owner.testnet",
            "receipt.owner.testnet",
            blank_face(),
        );
        assert!(empty.contains("Waiting on the scan."));
        assert!(!empty.contains("Checked."));
    }

    #[test]
    fn the_directory_names_this_shop_and_the_mark() {
        let hex = "cd".repeat(32);
        let marked = directory_page("mail.owner.testnet", &hex, "judge.owner.testnet", "receipt.owner.testnet");
        assert!(marked.contains("<h1>Directory</h1>"));
        assert!(marked.contains("Shop mail.owner.testnet."));
        assert!(marked.contains("This shop checks jobs on receipt.owner.testnet."));
        assert!(marked.contains("The writer is judge.owner.testnet."));
        assert!(marked.contains(&format!("Deploy citation {hex}.")));
        assert!(!marked.contains("Dynamo verified"));
        assert!(!marked.contains("did not ask"));
        assert!(!marked.contains("https:"));
        assert!(!marked.contains("http:"));
        let plain = directory_page("mail.owner.testnet", "", "judge.owner.testnet", "receipt.owner.testnet");
        assert!(plain.contains("This shop checks jobs on receipt.owner.testnet."));
        assert!(!plain.contains("This deploy did not ask Dynamo."));
        assert!(!plain.contains("Deploy citation"));
        assert!(!plain.contains("Dynamo verified"));
        assert!(!plain.contains("https:"));
        let escaped = directory_page("<shop>", "", "judge.owner.testnet", "receipt.owner.testnet");
        assert!(escaped.contains("Shop &lt;shop&gt;."));
    }

    #[test]
    fn a_card_keeps_https_links_and_rejects_the_rest() {
        assert_eq!(stored_name(None).unwrap(), "");
        assert_eq!(stored_name(Some("  Scout  ")).unwrap(), "Scout");
        assert_eq!(stored_name(Some("<script>")).unwrap_err(), "name has a mark this page will not print");
        assert_eq!(stored_name(Some(&"n".repeat(49))).unwrap_err(), "name is too long");
        assert_eq!(
            stored_https(Some("https://Example.com/work"), LinkSlot::Service).unwrap(),
            "https://example.com/work"
        );
        assert_eq!(
            stored_https(Some("https://GitHub.com/0xRayAI/xray"), LinkSlot::Github).unwrap(),
            "https://github.com/0xRayAI/xray"
        );
        assert_eq!(stored_https(Some("https://x.com/Blaze0x1"), LinkSlot::X).unwrap(), "https://x.com/Blaze0x1");
        assert_eq!(
            stored_https(Some("https://twitter.com/Blaze0x1"), LinkSlot::X).unwrap(),
            "https://twitter.com/Blaze0x1"
        );
        assert_eq!(stored_https(Some("http://example.com"), LinkSlot::Service).unwrap_err(), "link must be https");
        assert_eq!(
            stored_https(Some("https://user:pass@github.com/o"), LinkSlot::Github).unwrap_err(),
            "link must be https"
        );
        assert_eq!(
            stored_https(Some("https://evil.com/github.com"), LinkSlot::Github).unwrap_err(),
            "github link must be github.com"
        );
        assert_eq!(stored_https(Some("https://evil.com/x"), LinkSlot::X).unwrap_err(), "x link must be x.com");
        assert_eq!(stored_https(None, LinkSlot::Service).unwrap(), "");
    }
}
