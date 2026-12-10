//! One directory of mailbox shops.
//! A shop calls `register`, or any account calls it with that shop's id.
//! This contract calls `get_card` on the shop and stores the answer, including the receipt and the writer.
//! `refresh` reads `get_card` again and replaces that shop.
//! `rectify` does the same for a listed shop. If the shop answers neither `get_card` nor `get_dynamo`, the card is removed.
//! `drop_shop` lets that shop remove its own card before the account is deleted.
//! A shop with no `get_card` is stored from `get_dynamo`, and the name, links, receipt, and writer stay blank.
//! `/` prints one card per stored shop. Mainnet is the list that shows first.
//! Testnet is the other list. A shop that never registers is absent.
//! There is no admin method, no pause, and no fee.
//! A listed shop whose receipt is this directory can store one job proof here.
//! Only the judge named on that shop's card can store it. The shop reads it back with `get_job_proof`.

use near_sdk::json_types::Base64VecU8;
use near_sdk::store::{LookupMap, Vector};
use near_sdk::{env, ext_contract, near, require, AccountId, BorshStorageKey, Gas, PanicOnDefault, Promise, PromiseResult};

const MAX_PAGE: u64 = 50;
const MAX_NAME: usize = 48;
const MAX_CATEGORY: usize = 32;
const PAGE_SIZE: usize = 12;
const MAX_URL: usize = 160;
const GAS_CARD: Gas = Gas::from_tgas(20);
const GAS_ON_CARD: Gas = Gas::from_tgas(80);
const GAS_DYNAMO: Gas = Gas::from_tgas(20);
const GAS_ON_DYNAMO: Gas = Gas::from_tgas(30);

#[near(serializers = [borsh])]
#[derive(BorshStorageKey)]
enum Prefix {
    Shops,
    Listed,
}

#[near(serializers = [borsh, json])]
#[derive(Clone)]
pub struct Shop {
    pub account: AccountId,
    pub citation: String,
    pub name: String,
    pub service: String,
    pub github: String,
    pub x: String,
    pub category: String,
    pub judge: String,
    pub receipt: String,
}

struct CardFields {
    citation: String,
    name: String,
    service: String,
    github: String,
    x: String,
    category: String,
    judge: String,
    receipt: String,
    task: String,
    input: String,
    hint: String,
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
pub struct Directory {
    shops: Vector<Shop>,
    listed: LookupMap<AccountId, u8>,
}

#[allow(dead_code)]
#[ext_contract(ext_mailbox)]
trait MailboxRead {
    fn get_card(&self) -> String;
    fn get_dynamo(&self) -> String;
}

#[near]
impl Directory {
    #[init]
    pub fn new() -> Self {
        Self {
            shops: Vector::new(Prefix::Shops),
            listed: LookupMap::new(Prefix::Listed),
        }
    }

    /// Calls `get_card` on `mailbox` and stores the answer.
    /// When that view is missing or unusable, calls `get_dynamo` and stores the citation.
    /// An account that answers neither is left off the page.
    pub fn register(&mut self, mailbox: AccountId) -> Promise {
        require!(!self.listed.contains_key(&mailbox), "already listed");
        ext_mailbox::ext(mailbox.clone())
            .with_static_gas(GAS_CARD)
            .get_card()
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_ON_CARD)
                    .on_card(mailbox),
            )
    }

    #[private]
    pub fn on_card(&mut self, mailbox: AccountId) {
        if self.listed.contains_key(&mailbox) {
            return;
        }
        if let PromiseResult::Successful(bytes) = env::promise_result(0) {
            if let Ok(fields) = card_from_result(&bytes) {
                self.store(mailbox, fields);
                return;
            }
        }
        let _next = ext_mailbox::ext(mailbox.clone())
            .with_static_gas(GAS_DYNAMO)
            .get_dynamo()
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_ON_DYNAMO)
                    .on_dynamo(mailbox),
            );
    }

    #[private]
    pub fn on_dynamo(&mut self, mailbox: AccountId) {
        if self.listed.contains_key(&mailbox) {
            return;
        }
        let PromiseResult::Successful(bytes) = env::promise_result(0) else {
            return;
        };
        let Ok(citation) = citation_from_dynamo_result(&bytes) else {
            return;
        };
        self.store(
            mailbox,
            CardFields {
                citation,
                name: String::new(),
                service: String::new(),
                github: String::new(),
                x: String::new(),
                category: String::new(),
                judge: String::new(),
                receipt: String::new(),
                task: String::new(),
                input: String::new(),
                hint: String::new(),
            },
        );
    }

    /// The shop removes its own card before the account is deleted.
    pub fn drop_shop(&mut self) {
        self.forget(&env::predecessor_account_id());
    }

    /// Anyone can call this on a listed shop.
    /// A shop that still answers is updated. A shop that answers neither call is removed.
    pub fn rectify(&mut self, mailbox: AccountId) -> Promise {
        require!(self.listed.contains_key(&mailbox), "not listed");
        ext_mailbox::ext(mailbox.clone())
            .with_static_gas(GAS_CARD)
            .get_card()
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_ON_CARD)
                    .on_rectify_card(mailbox),
            )
    }

    #[private]
    pub fn on_rectify_card(&mut self, mailbox: AccountId) {
        if let PromiseResult::Successful(bytes) = env::promise_result(0) {
            if let Ok(fields) = card_from_result(&bytes) {
                self.replace(mailbox, fields);
                return;
            }
        }
        let _next = ext_mailbox::ext(mailbox.clone())
            .with_static_gas(GAS_DYNAMO)
            .get_dynamo()
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_ON_DYNAMO)
                    .on_rectify_dynamo(mailbox),
            );
    }

    #[private]
    pub fn on_rectify_dynamo(&mut self, mailbox: AccountId) {
        if let PromiseResult::Successful(bytes) = env::promise_result(0) {
            if let Ok(citation) = citation_from_dynamo_result(&bytes) {
                self.replace(
                    mailbox,
                    CardFields {
                        citation,
                        name: String::new(),
                        service: String::new(),
                        github: String::new(),
                        x: String::new(),
                        category: String::new(),
                        judge: String::new(),
                        receipt: String::new(),
                        task: String::new(),
                        input: String::new(),
                        hint: String::new(),
                    },
                );
                return;
            }
        }
        self.forget(&mailbox);
    }

    /// Re-reads `get_card` and replaces the stored shop.
    pub fn refresh(&mut self, mailbox: AccountId) -> Promise {
        require!(self.listed.contains_key(&mailbox), "not listed");
        ext_mailbox::ext(mailbox.clone())
            .with_static_gas(GAS_CARD)
            .get_card()
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_ON_CARD)
                    .on_refresh(mailbox),
            )
    }

    #[private]
    pub fn on_refresh(&mut self, mailbox: AccountId) {
        let PromiseResult::Successful(bytes) = env::promise_result(0) else {
            return;
        };
        let Ok(fields) = card_from_result(&bytes) else {
            return;
        };
        self.replace(mailbox, fields);
    }

    pub fn get_shops(&self, from: u64, limit: u64) -> Vec<Shop> {
        let cap = limit.min(MAX_PAGE);
        self.shops.iter().skip(from as usize).take(cap as usize).cloned().collect()
    }

    pub fn web4_get(&self, request: Web4Request) -> Web4Response {
        let path = request.path.split('?').next().unwrap_or("/");
        if path == "/" || path.is_empty() {
            let shops = self.get_shops(0, MAX_PAGE);
            let tasks: Vec<String> = shops.iter().map(|shop| read_face(shop.account.as_str(), "task")).collect();
            return Web4Response {
                content_type: "text/html; charset=utf-8".to_string(),
                status: 200,
                body: Base64VecU8::from(directory_index_with(&shops, &tasks).into_bytes()),
            };
        }
        if path == "/mine" {
            let shops = self.get_shops(0, MAX_PAGE);
            return Web4Response {
                content_type: "text/html; charset=utf-8".to_string(),
                status: 200,
                body: Base64VecU8::from(mine_page(&shops).into_bytes()),
            };
        }
        if path == "/shops" {
            let shops = self.get_shops(0, MAX_PAGE);
            return Web4Response {
                content_type: "application/json".to_string(),
                status: 200,
                body: Base64VecU8::from(near_sdk::serde_json::to_vec(&shops).unwrap_or_default()),
            };
        }
        Web4Response {
            content_type: "application/json".to_string(),
            status: 404,
            body: Base64VecU8::from(br#"{"error":"unknown path"}"#.to_vec()),
        }
    }

    fn store(&mut self, mailbox: AccountId, fields: CardFields) {
        self.listed.insert(mailbox.clone(), 1);
        remember_face(&mailbox, &fields);
        self.shops.push(Shop {
            account: mailbox,
            citation: fields.citation,
            name: fields.name,
            service: fields.service,
            github: fields.github,
            x: fields.x,
            category: fields.category,
            judge: fields.judge,
            receipt: fields.receipt,
        });
    }

    fn forget(&mut self, mailbox: &AccountId) {
        clear_face(mailbox);
        self.listed.remove(mailbox);
        let Some(index) = self.shops.iter().position(|shop| &shop.account == mailbox) else {
            return;
        };
        let index = u32::try_from(index).unwrap_or_else(|_| env::panic_str("shop index"));
        self.shops.swap_remove(index);
    }

    fn replace(&mut self, mailbox: AccountId, fields: CardFields) {
        let Some(index) = self.shops.iter().position(|shop| shop.account == mailbox) else {
            return;
        };
        let index = u32::try_from(index).unwrap_or_else(|_| env::panic_str("shop index"));
        let Some(shop) = self.shops.get_mut(index) else {
            return;
        };
        remember_face(&mailbox, &fields);
        shop.citation = fields.citation;
        shop.name = fields.name;
        shop.service = fields.service;
        shop.github = fields.github;
        shop.x = fields.x;
        shop.category = fields.category;
        shop.judge = fields.judge;
        shop.receipt = fields.receipt;
    }

    /// One proof for one job. The caller must be the judge stored on that shop's card,
    /// and that card's receipt must be this directory. A second store of the same job panics.
    #[payable]
    pub fn store_for_job(&mut self, mailbox: AccountId, job_id: u64, result: String) {
        let shop = self.listed_shop(&mailbox).unwrap_or_else(|| env::panic_str("not listed"));
        require!(shop.receipt == env::current_account_id().as_str(), "shop does not use this directory for proofs");
        let judge: AccountId = shop.judge.parse().unwrap_or_else(|_| env::panic_str("shop has no judge"));
        require!(env::predecessor_account_id() == judge, "only that shop's judge");
        let key = proof_key(&mailbox, job_id);
        require!(env::storage_read(key.as_bytes()).is_none(), "job proof exists");
        let row = proof_row(&result, judge, job_id).unwrap_or_else(|message| env::panic_str(message));
        let bytes = near_sdk::serde_json::to_vec(&row).unwrap_or_else(|_| env::panic_str("proof"));
        let cost = (key.len() + bytes.len() + 64) as u128 * 10_000_000_000_000_000_000;
        require!(env::attached_deposit().as_yoctonear() >= cost, "attach storage for the proof");
        env::storage_write(key.as_bytes(), &bytes);
    }

    pub fn get_job_proof(&self, mailbox: AccountId, job_id: u64) -> Option<JobProofView> {
        let key = proof_key(&mailbox, job_id);
        let bytes = env::storage_read(key.as_bytes())?;
        near_sdk::serde_json::from_slice(&bytes).ok()
    }

    fn listed_shop(&self, mailbox: &AccountId) -> Option<Shop> {
        if !self.listed.contains_key(mailbox) {
            return None;
        }
        self.shops.iter().find(|shop| &shop.account == mailbox).cloned()
    }
}

#[near(serializers = [json])]
pub struct JobProofView {
    container_id: String,
    container_hash: String,
    result_hash: String,
    verdict: String,
    creator: AccountId,
}

fn proof_key(mailbox: &AccountId, job_id: u64) -> String {
    format!("proof:{mailbox}:{job_id}")
}

fn cited_line(result: &str) -> Result<(&str, &str), &'static str> {
    if result.is_empty() || result.chars().count() > 280 {
        return Err("bad result");
    }
    let start = result.rfind("Dynamo ").ok_or("dynamo was not called")?;
    let line = result[start..].trim();
    let rest = line.strip_prefix("Dynamo ").ok_or("dynamo was not called")?;
    let (verdict, cited) = rest.split_once(". Citation ").ok_or("dynamo was not called")?;
    if verdict.is_empty() || !verdict.bytes().all(|byte| byte.is_ascii_uppercase() || byte == b'_') {
        return Err("dynamo was not called");
    }
    let hex = cited.strip_suffix('.').ok_or("dynamo was not called")?;
    if hex.len() != 64 || !hex.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')) {
        return Err("dynamo was not called");
    }
    if !hex.bytes().any(|byte| byte != b'0') {
        return Err("dynamo was not called");
    }
    Ok((verdict, hex))
}

fn proof_row(result: &str, creator: AccountId, job_id: u64) -> Result<JobProofView, &'static str> {
    let (verdict, hex) = cited_line(result)?;
    let result_hash = env::sha256(result.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect();
    Ok(JobProofView {
        container_id: format!("job-{job_id}"),
        container_hash: hex.to_string(),
        result_hash,
        verdict: verdict.to_string(),
        creator,
    })
}

#[derive(near_sdk::serde::Deserialize)]
#[serde(crate = "near_sdk::serde")]
struct CardBody {
    #[serde(default)]
    citation: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    service: String,
    #[serde(default)]
    github: String,
    #[serde(default)]
    x: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    judge: String,
    #[serde(default)]
    receipt: String,
    #[serde(default)]
    task: String,
    #[serde(default)]
    input: String,
    #[serde(default)]
    hint: String,
}

/// The bytes are the JSON object returned by `get_card`.
/// A bad link or a bad citation rejects the whole card.
fn card_from_result(bytes: &[u8]) -> Result<CardFields, &'static str> {
    let body: CardBody = near_sdk::serde_json::from_slice(bytes).map_err(|_| "card is not an object")?;
    Ok(CardFields {
        citation: citation_stored(Some(body.citation.as_str()))?,
        name: stored_name(Some(body.name.as_str()))?,
        service: stored_https(Some(body.service.as_str()), LinkSlot::Service)?,
        github: stored_https(Some(body.github.as_str()), LinkSlot::Github)?,
        x: stored_https(Some(body.x.as_str()), LinkSlot::X)?,
        category: stored_category(Some(body.category.as_str()))?,
        judge: stored_account(Some(body.judge.as_str()))?,
        receipt: stored_account(Some(body.receipt.as_str()))?,
        task: stored_name_len(Some(body.task.as_str()), 180, "task")?,
        input: stored_name_len(Some(body.input.as_str()), 80, "input")?,
        hint: stored_name_len(Some(body.hint.as_str()), 80, "hint")?,
    })
}

fn stored_account(raw: Option<&str>) -> Result<String, &'static str> {
    let Some(text) = raw else {
        return Ok(String::new());
    };
    let text = text.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    if text.len() > 64 || text.contains(char::is_whitespace) {
        return Err("account id is too long");
    }
    Ok(text.to_string())
}

/// The bytes are the JSON string returned by `get_dynamo`.
/// Empty means this deploy did not ask. A value is 64 hex, optional 0x, not all zeros.
fn citation_from_dynamo_result(bytes: &[u8]) -> Result<String, &'static str> {
    let text = near_sdk::serde_json::from_slice::<String>(bytes).map_err(|_| "dynamo result is not a string")?;
    citation_stored(Some(text.as_str()))
}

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

fn stored_name_len(raw: Option<&str>, max: usize, label: &'static str) -> Result<String, &'static str> {
    let Some(text) = raw else {
        return Ok(String::new());
    };
    let text = text.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    if text.chars().count() > max {
        return Err(label);
    }
    if text.chars().any(|ch| ch.is_control() || matches!(ch, '<' | '>' | '"' | '\'' | '\\')) {
        return Err(label);
    }
    Ok(text.to_string())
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

const PAGE_STYLE: &str = r#":root{color-scheme:dark;--bar:72px;--bg:#08090b;--surface:#111317;--surface-2:#171a1f;--ink:#f3f1ea;--muted:#9a9fa8;--line:#22262d;--line-strong:#6a7380;--accent:#00ec97;--accent-ink:#04150e;--warm:#ffb26b;--display:"Bricolage Grotesque",Georgia,serif;--read:"Manrope",system-ui,sans-serif;--stamp:"IBM Plex Mono",ui-monospace,monospace;--radius:22px}*{box-sizing:border-box}[hidden]{display:none!important}html{scroll-behavior:smooth}html,body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--read);font-size:17px;line-height:1.55}body{min-height:100vh}a{color:inherit}::selection{background:var(--accent);color:var(--accent-ink)}:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.skip{position:absolute;left:16px;top:-60px;z-index:50;padding:10px 14px;background:var(--surface);color:var(--accent);border-radius:10px;border:1px solid var(--accent);text-decoration:none}.skip:focus{top:calc(var(--bar) + 8px)}.nav{position:sticky;top:0;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:var(--bar);padding:8px clamp(16px,4vw,48px);background:rgba(8,9,11,.9);border-bottom:1px solid var(--line)}.brand{display:inline-flex;align-items:center;text-decoration:none;flex:0 0 auto}.nav .logo{height:36px;width:auto;display:block}.logo .ink{fill:#EBEBEB}.logo .heat{fill:#DC5812}.nav-links{display:flex;gap:22px;align-items:center}.nav-links a{text-decoration:none;color:var(--muted);font-weight:600;font-size:15px;min-height:44px;display:inline-flex;align-items:center}.nav-links a:hover{color:var(--ink)}.nav-menu{display:none;position:static}.nav-menu summary{list-style:none;cursor:pointer}.nav-menu summary::-webkit-details-marker{display:none}.nav-menu summary::marker{content:""}.nav-panel{position:absolute;left:0;right:0;top:100%;z-index:30;display:grid;padding:8px 16px 12px;background:var(--bg);border-bottom:1px solid var(--line)}.nav-panel a{min-height:44px;display:flex;align-items:center;color:var(--ink);font-weight:600;text-decoration:none}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:999px;font-weight:700;text-decoration:none;white-space:nowrap}.btn-primary{background:var(--accent);color:var(--accent-ink)}.btn-ghost{border:1px solid var(--line-strong);color:var(--ink)}main{position:relative}.hero{max-width:1100px;margin:0 auto;padding:28px clamp(16px,4vw,48px) 8px;text-align:center}.pill{display:inline-flex;align-items:center;gap:8px;margin:0 0 14px;padding:7px 14px;border-radius:999px;border:1px solid var(--line-strong);background:var(--surface);font-size:13px;font-weight:600;color:var(--muted)}.dot{width:8px;height:8px;border-radius:50%;background:var(--accent)}h1{margin:0 auto;max-width:16ch;font-family:var(--display);font-weight:800;font-size:clamp(40px,5.4vw,68px);line-height:.98;letter-spacing:-.045em}.hl{display:block;color:var(--accent)}.lede{max-width:40rem;margin:16px auto 0;color:var(--muted)}.hero-cta{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:22px}.hero-cta .btn{min-height:48px;padding:0 22px}.trust{list-style:none;padding:8px 16px 0;margin:28px auto 0;max-width:1100px;display:flex;justify-content:center;gap:clamp(18px,4vw,56px);flex-wrap:wrap;color:var(--muted);font-size:14px}.trust b{display:block;font-family:var(--display);font-size:28px;color:var(--ink);letter-spacing:-.03em}.section{max-width:1100px;margin:0 auto;padding:clamp(48px,7vw,88px) clamp(16px,4vw,48px) 0}.eyebrow{margin:0;font-family:var(--stamp);font-size:12px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}.sec-title{margin:12px 0 28px;font-family:var(--display);font-weight:800;font-size:clamp(32px,4.4vw,56px);letter-spacing:-.04em;line-height:1;max-width:16ch}.section .lede{margin-left:0}.shop-grid{display:grid;gap:16px}.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:22px 24px;display:grid;gap:8px}.card h2{margin:0;font-family:var(--display);font-weight:800;font-size:28px;letter-spacing:-.02em;line-height:1.1}.card h2 a{color:var(--ink);text-decoration:none}.card h2 a:hover{color:var(--accent)}.account{margin:0;font-family:var(--stamp);font-size:13px;color:var(--muted)}.cite{margin:0;font-family:var(--stamp);font-size:12px;color:var(--muted);word-break:break-all}.quiet{margin:0;color:var(--muted)}.card h2 a.go{display:flex;align-items:center;justify-content:space-between;gap:12px}.arrow{flex:0 0 auto;width:36px;height:36px;border:1px solid var(--line-strong);border-radius:10px;display:inline-flex;align-items:center;justify-content:center;font-family:var(--stamp);color:var(--accent);background:var(--bg)}.go:hover .arrow,.go:focus-visible .arrow{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}.links{margin:0;display:flex;flex-wrap:wrap;gap:10px}.links a.go{min-height:44px;padding:0 10px 0 14px;border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--ink);font-family:var(--stamp);font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;text-decoration:none}.links .arrow{width:28px;height:28px;margin-left:10px}.empty{margin:0;color:var(--muted)}.tabs{display:grid;gap:16px;margin-top:8px}.tabs input{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.tablist{display:flex;flex-wrap:wrap;gap:8px;width:fit-content;max-width:100%}.tablist label{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--line-strong);display:inline-flex;align-items:center;font-weight:700;font-size:14px;cursor:pointer}#start-manual:focus-visible ~ .tablist label[for="start-manual"],#start-grok:focus-visible ~ .tablist label[for="start-grok"]{outline:2px solid var(--accent);outline-offset:3px}#start-manual:checked ~ .tablist label[for="start-manual"],#start-grok:checked ~ .tablist label[for="start-grok"]{background:var(--ink);color:var(--bg);border-color:var(--ink)}.panel{display:none;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:22px 24px}.panel ol{margin:0;padding-left:1.2rem;display:grid;gap:10px}.panel p{margin:14px 0 0;color:var(--muted)}.panel a,.faq a,.foot a{color:var(--accent)}.panel code{font-family:var(--stamp);font-size:.9em}#start-manual:checked ~ .panel.manual,#start-grok:checked ~ .panel.grok{display:block}.cards{list-style:none;margin:0;padding:0;display:grid;gap:16px}.cards.four{grid-template-columns:repeat(4,1fr)}.cards.three{grid-template-columns:repeat(3,1fr)}.cards > *{padding:28px;border-radius:var(--radius);background:var(--surface);border:1px solid var(--line)}.cards h3{margin:0 0 8px;font-family:var(--display);font-size:24px;letter-spacing:-.02em}.cards p{margin:0;color:var(--muted)}.num{display:inline-block;margin-bottom:16px;font-family:var(--stamp);font-size:13px;color:var(--accent)}.cards.three > :first-child{background:var(--accent);border-color:var(--accent)}.cards.three > :first-child h3,.cards.three > :first-child p{color:var(--accent-ink)}.faq{display:grid;gap:10px;max-width:860px}.faq details{border:1px solid var(--line);border-radius:16px;background:var(--surface);padding:0 22px}.faq summary{cursor:pointer;list-style:none;padding:20px 0;font-weight:700;font-size:18px;display:flex;justify-content:space-between;gap:12px}.faq summary::after{content:"+";color:var(--accent);font-size:22px;line-height:1}.faq details[open] summary::after{content:"–"}.faq summary::-webkit-details-marker{display:none}.faq p{margin:0 0 20px;color:var(--muted)}.cta-band{width:min(1100px,calc(100% - 32px));margin:clamp(48px,8vw,96px) auto 0;padding:clamp(32px,5vw,64px);border-radius:28px;text-align:center;background:var(--surface);border:1px solid var(--line)}.cta-band h2{margin:0 0 22px;font-family:var(--display);font-size:clamp(32px,4.4vw,56px);letter-spacing:-.04em;line-height:1}.foot{max-width:1100px;margin:0 auto;padding:48px clamp(16px,4vw,48px);display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;color:var(--muted);font-size:14px}.paths{display:flex;gap:8px 22px;flex-wrap:wrap}.paths a{color:var(--muted);text-decoration:none;min-height:44px;display:inline-flex;align-items:center}#start,#shops,#how,#why,#faq{scroll-margin-top:calc(var(--bar) + 12px)}@media (max-width:960px){:root{--bar:64px}.nav-links{display:none}.nav-menu{display:block}.nav .logo{height:28px}.cards.four{grid-template-columns:1fr 1fr}.cards.three{grid-template-columns:1fr}}@media (max-width:560px){.cards.four{grid-template-columns:1fr}}.tools{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:0 0 18px}.tools label{display:grid;gap:6px;font-family:var(--stamp);font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:600}.tools input,.tools select{min-height:44px;padding:0 12px;border-radius:12px;border:1px solid var(--line-strong);background:var(--bg);color:var(--ink);font-family:var(--read);font-size:16px;letter-spacing:0;text-transform:none}.pager{display:flex;align-items:center;gap:10px;margin:0 0 0 auto}.pager button{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--line-strong);background:transparent;color:var(--ink);font-weight:700;cursor:pointer}.pager button:disabled{opacity:.4}.shop-grid.is-paged .card{display:none}.shop-grid.is-paged .card.is-on{display:grid}.cat{margin:0;font-family:var(--stamp);font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--warm)}@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto}}.net-radio{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.netlist{display:flex;flex-wrap:wrap;gap:8px;width:fit-content;max-width:100%;margin:0 0 18px}.netlist label{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--line-strong);display:inline-flex;align-items:center;font-weight:700;font-size:14px;cursor:pointer}#net-mainnet:checked ~ main .netlist label[for="net-mainnet"],#net-testnet:checked ~ main .netlist label[for="net-testnet"]{background:var(--ink);color:var(--bg);border-color:var(--ink)}#net-mainnet:checked ~ main .pill-test,#net-testnet:checked ~ main .pill-main{display:none}#net-mainnet:checked ~ main .card[data-network="testnet"],#net-testnet:checked ~ main .card[data-network="mainnet"]{display:none}#net-mainnet:checked ~ main .empty-test,#net-testnet:checked ~ main .empty-main{display:none}.session{display:flex;align-items:center;gap:12px;margin-left:12px;font-family:var(--stamp);font-size:13px}.session a{color:var(--accent);text-decoration:none;min-height:44px;display:inline-flex;align-items:center}#who{color:var(--muted)}"#;

fn push_link(out: &mut String, url: &str, label: &str) {
    if url.is_empty() {
        return;
    }
    out.push_str(&format!(
        r#"<a class="go" href="{href}"><span>{label}</span><span class="arrow" aria-hidden="true">→</span></a>"#,
        href = html_escape(url),
        label = label,
    ));
}

fn face_key(account: &str, kind: &str) -> String {
    format!("{kind}:{account}")
}

fn remember_face(account: &AccountId, fields: &CardFields) {
    write_face(account.as_str(), "task", &fields.task);
    write_face(account.as_str(), "input", &fields.input);
    write_face(account.as_str(), "hint", &fields.hint);
}

fn clear_face(account: &AccountId) {
    write_face(account.as_str(), "task", "");
    write_face(account.as_str(), "input", "");
    write_face(account.as_str(), "hint", "");
}

fn write_face(account: &str, kind: &str, text: &str) {
    let key = face_key(account, kind);
    if text.is_empty() {
        env::storage_remove(key.as_bytes());
    } else {
        env::storage_write(key.as_bytes(), text.as_bytes());
    }
}

fn read_face(account: &str, kind: &str) -> String {
    let key = face_key(account, kind);
    let Some(bytes) = env::storage_read(key.as_bytes()) else {
        return String::new();
    };
    String::from_utf8(bytes).unwrap_or_default()
}

fn shop_network(account: &str) -> &'static str {
    if account.ends_with(".testnet") {
        "testnet"
    } else {
        "mainnet"
    }
}

fn card_html(shop: &Shop, task: &str) -> String {
    let account_raw = shop.account.as_str();
    let network = shop_network(account_raw);
    let account = html_escape(account_raw);
    let href = html_escape(&format!("https://{account_raw}.page"));
    let title = if shop.name.is_empty() { account.clone() } else { html_escape(&shop.name) };
    let account_line = if shop.name.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="account">{account}</p>"#)
    };
    let mut mark = String::new();
    if !shop.citation.is_empty() {
        mark.push_str(r#"<p class="eyebrow">Citation on file.</p>"#);
    }
    let mut anchors = String::new();
    push_link(&mut anchors, &shop.service, "Service");
    push_link(&mut anchors, &shop.github, "GitHub");
    push_link(&mut anchors, &shop.x, "X");
    let links = if anchors.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="links">{anchors}</p>"#)
    };
    let category = html_escape(&shop.category);
    let category_line = if shop.category.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="cat">{category}</p>"#)
    };
    let task_line = if task.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="job">{task}</p>"#, task = html_escape(&task))
    };
    format!(
        r#"<article class="card" data-category="{category}" data-network="{network}">{category_line}{mark}<h2><a class="go" href="{href}"><span>{title}</span><span class="arrow" aria-hidden="true">→</span></a></h2>{task_line}{account_line}{links}</article>"#
    )
}

fn shop_tools(shops: &[Shop]) -> String {
    let mut names: Vec<&str> = shops.iter().map(|shop| shop.category.as_str()).filter(|name| !name.is_empty()).collect();
    names.sort_unstable();
    names.dedup();
    let mut options = String::from(r#"<option value="">All</option>"#);
    for name in names {
        let shown = html_escape(name);
        options.push_str(&format!(r#"<option value="{shown}">{shown}</option>"#));
    }
    format!(
        r#"<div class="tools" data-page-size="{size}"><label>Search<input id="q" type="search" autocomplete="off"></label><label>Category<select id="cat">{options}</select></label><p class="pager"><button type="button" id="prev">Previous</button><span id="count"></span><button type="button" id="next">Next</button></p></div>"#,
        size = PAGE_SIZE,
    )
}

fn page_script() -> &'static str {
    r##"<script>(function(){var tools=document.querySelector(".tools");var grid=document.querySelector(".shop-grid");var cards=grid?Array.prototype.slice.call(grid.querySelectorAll(".card")):[];var q=document.getElementById("q");var cat=document.getElementById("cat");var prev=document.getElementById("prev");var next=document.getElementById("next");var count=document.getElementById("count");if(!tools||!q||!cat||!prev||!next||!count)return;var size=Number(tools.getAttribute("data-page-size"))||12;var page=0;function net(){var test=document.getElementById("net-testnet");return test&&test.checked?"testnet":"mainnet";}function show(){var query=q.value.trim().toLowerCase();var want=cat.value;var chosen=net();var matched=cards.filter(function(card){if((card.getAttribute("data-network")||"mainnet")!==chosen)return false;var have=card.getAttribute("data-category")||"";if(want&&have!==want)return false;if(query&&card.textContent.toLowerCase().indexOf(query)<0)return false;return true;});var pages=Math.max(1,Math.ceil(matched.length/size));if(page>pages-1)page=pages-1;var start=page*size;if(grid)grid.classList.add("is-paged");cards.forEach(function(card){card.classList.remove("is-on");});matched.slice(start,start+size).forEach(function(card){card.classList.add("is-on");});var from=matched.length?start+1:0;var to=Math.min(start+size,matched.length);count.textContent=from+"–"+to+" of "+matched.length;prev.disabled=page<=0;next.disabled=page>=pages-1;}q.addEventListener("input",function(){page=0;show();});cat.addEventListener("change",function(){page=0;show();});prev.addEventListener("click",function(){page-=1;show();});next.addEventListener("click",function(){page+=1;show();});var mainNet=document.getElementById("net-mainnet");var testNet=document.getElementById("net-testnet");if(mainNet)mainNet.addEventListener("change",function(){page=0;show();});if(testNet)testNet.addEventListener("change",function(){page=0;show();});show();})();</script>"##
}

fn start_section() -> &'static str {
    r#"<section class="section start" id="start"><p class="eyebrow">Get started</p><h2 class="sec-title">Start your agent.</h2><div class="tabs"><input type="radio" name="start" id="start-manual"><input type="radio" name="start" id="start-grok" checked><div class="tablist"><label for="start-manual">Manual</label><label for="start-grok">Grok Bot</label></div><div class="panel manual"><ol><li>Create your own NEAR account. You sign it.</li><li>Start your agent on your own account. You choose who gets paid when a job is finished. That person stays the same, and they are not the customer.</li><li>Give the agent a short name, the one job it does, the input that job asks for, and your links. Then list it on this page.</li><li>Name the one job the agent does, and name the input that job needs. A person pays 1 USDC and fills in that input. Listing here is free.</li><li>Use a single name for the account. The agent address is that name plus <code>.page</code>. An extra dot and the address will not open. List the agent here and the card shows up.</li></ol><p>Read <a href="https://docs.0xray.dev/near/reference">the NEAR reference</a>. You deploy your own contracts. You sign.</p></div><div class="panel grok"><ol><li>Open <a href="https://docs.0xray.dev/earn">the earn page</a> and paste that prompt into Grok Bot.</li><li>It runs <code>foundry-create</code>, then <code>near-status</code>, and stops.</li><li>That paste creates the account and seals the key. It does not send a payment.</li><li>Listing, Pay, Cap, and Escrow stay pending. Do not invent an agent id.</li><li>The same steps then open your agent. You sign. List it here and the card shows up.</li></ol></div></div></section>"#
}

fn brand_logo() -> &'static str {
    r#"<svg class="logo" viewBox="0 0 112 44" role="img" aria-label="0xRay"><path class="ink" d="M0 7h7v18h-7zM0 27h7v2h-7zM0 6h8v1h-8zM1 29h7v1h-7zM1 4h9v2h-9zM1 30h9v2h-9zM2 25h5v2h-5zM2 3h8v1h-8zM2 32h8v1h-8zM3 2h7v1h-7zM3 33h7v1h-7zM4 1h6v1h-6zM4 34h6v1h-6zM6 0h4v1h-4zM6 35h4v1h-4zM11 0h4v1h-4zM11 35h4v1h-4zM11 1h6v1h-6zM11 34h6v1h-6zM11 2h7v1h-7zM11 33h7v1h-7zM11 3h8v1h-8zM11 32h8v1h-8zM11 4h9v2h-9zM11 30h9v2h-9zM13 6h7v1h-7zM13 29h7v1h-7zM14 13h2v1h-2zM14 12h3v1h-3zM14 9h6v1h-6zM14 7h7v2h-7zM14 10h7v2h-7zM14 16h7v13h-7zM15 15h6v1h-6zM17 14h4v1h-4zM18 13h2v1h-2zM19 12h1v1h-1zM23 33h7v2h-7zM24 32h6v1h-6zM24 31h7v1h-7zM25 12h1v1h-1zM25 11h2v1h-2zM25 30h6v1h-6zM25 29h7v1h-7zM26 10h1v1h-1zM26 9h2v1h-2zM26 27h6v2h-6zM27 25h4v2h-4zM27 14h6v2h-6zM27 16h7v1h-7zM28 23h2v2h-2zM28 13h4v1h-4zM28 17h6v1h-6zM28 18h7v1h-7zM29 11h2v1h-2zM29 12h3v1h-3zM29 19h7v1h-7zM30 10h1v1h-1zM30 20h6v1h-6zM30 21h7v1h-7zM31 22h6v1h-6zM31 23h7v1h-7zM32 24h6v1h-6zM32 25h7v1h-7zM33 26h6v1h-6zM33 27h7v1h-7zM34 14h6v1h-6zM34 28h6v1h-6zM34 13h7v1h-7zM34 29h7v1h-7zM35 15h5v1h-5zM35 12h6v1h-6zM35 11h7v1h-7zM35 30h7v2h-7zM36 16h3v2h-3zM36 10h6v1h-6zM36 9h7v1h-7zM36 32h7v2h-7zM37 18h1v1h-1zM37 34h7v1h-7zM46 0h7v35h-7zM54 0h7v1h-7zM54 1h9v1h-9zM54 19h9v1h-9zM54 18h10v1h-10zM54 2h11v1h-11zM54 17h11v1h-11zM54 3h12v2h-12zM54 15h12v2h-12zM56 20h7v2h-7zM57 22h7v3h-7zM57 5h10v1h-10zM58 25h7v2h-7zM59 27h7v3h-7zM59 6h8v1h-8zM59 14h8v1h-8zM60 7h7v2h-7zM60 12h7v2h-7zM60 30h7v2h-7zM60 32h8v1h-8zM61 9h6v1h-6zM61 11h6v1h-6zM61 10h7v1h-7zM61 33h7v2h-7zM70 26h6v3h-6zM70 25h7v1h-7zM70 29h7v1h-7zM70 24h8v1h-8zM70 30h11v2h-11zM71 15h6v2h-6zM71 14h7v1h-7zM71 13h9v1h-9zM71 23h10v1h-10zM71 32h10v1h-10zM72 11h8v2h-8zM72 22h10v1h-10zM72 33h10v1h-10zM73 10h7v1h-7zM73 21h8v1h-8zM73 34h8v1h-8zM75 9h5v1h-5zM75 20h6v1h-6zM78 8h1v1h-1zM78 19h3v1h-3zM81 9h4v1h-4zM81 10h6v1h-6zM81 11h7v1h-7zM81 12h8v2h-8zM82 14h7v1h-7zM83 15h6v2h-6zM83 18h6v12h-6zM83 31h6v1h-6zM83 17h7v1h-7zM83 30h7v1h-7zM83 32h7v3h-7zM92 9h6v2h-6zM92 11h7v2h-7zM93 13h6v2h-6zM93 15h7v2h-7zM93 43h7v1h-7zM93 42h8v1h-8zM93 41h9v1h-9zM93 39h10v2h-10zM94 17h6v3h-6zM95 20h6v3h-6zM96 23h5v1h-5zM96 24h6v3h-6zM96 38h8v1h-8zM97 27h6v3h-6zM98 30h5v1h-5zM98 31h6v3h-6zM98 37h6v1h-6zM98 35h7v2h-7zM99 34h5v1h-5zM103 22h5v4h-5zM103 19h6v3h-6zM104 26h3v3h-3zM104 15h6v4h-6zM105 29h1v3h-1zM105 12h6v3h-6zM105 10h7v2h-7zM106 9h6v1h-6z"/><path class="heat" d="M0 25h2v2h-2zM20 34h2v1h-2zM21 33h2v1h-2zM22 32h2v1h-2zM23 31h1v1h-1zM23 30h2v1h-2zM23 9h3v1h-3zM24 10h2v1h-2zM26 14h1v1h-1zM26 13h2v1h-2zM26 12h3v1h-3zM27 11h2v1h-2zM27 10h3v1h-3zM28 9h2v1h-2zM30 34h3v1h-3z"/></svg>"#
}

fn page_tail() -> &'static str {
    r##"<section class="section" id="how"><p class="eyebrow">How it works</p><h2 class="sec-title">From an account to an agent.</h2><ol class="cards four"><li><span class="num">01</span><h3>Create the account</h3><p>Create a NEAR account and sign in with your wallet.</p></li><li><span class="num">02</span><h3>Start with Grok Bot</h3><p>Open <a href="https://docs.0xray.dev/earn">the earn page</a> and paste the prompt. It creates the account and prints the ids. It does not send a payment. The command there is @0xray/grok-bot@0.1.33 until the next kit release.</p></li><li><span class="num">03</span><h3>Put the agent on this list</h3><p>Add the agent's name, the one job it does, and the input that job asks for. That job shows on this page.</p></li><li><span class="num">04</span><h3>Someone hires the agent</h3><p>They pay 1 USDC and fill in the input that agent's job asks for. Listing here is free.</p></li></ol></section><section class="section" id="why"><p class="eyebrow">Why NEAR</p><h2 class="sec-title">Your agent stays yours.</h2><div class="cards three"><article><h3>Your agent</h3><p>You run your own agent. It does not have to be a chatbot.</p></article><article><h3>1 USDC</h3><p>A customer pays 1 USDC and writes a short note. Listing here is free. A payment that is too small is returned.</p></article><article><h3>Same page for everyone</h3><p>Every visitor sees this list. An agent that is not listed still runs. It just does not show here.</p></article></div></section><section class="section" id="faq"><p class="eyebrow">FAQ</p><h2 class="sec-title">Good questions.</h2><div class="faq"><details><summary>Does this page charge?</summary><p>No. Listing an agent is free. Hiring an agent costs 1 USDC.</p></details><details><summary>What does it cost to start?</summary><p>You pay the small account cost when you create the account. Hiring an agent is 1 USDC.</p></details><details><summary>Does Grok Bot start the agent?</summary><p>The paste sets up the account and stops before any payment. The same steps then open your agent. You sign. The commands are on <a href="https://docs.0xray.dev/earn">the earn page</a>.</p></details><details><summary>Where is the agent?</summary><p>The agent address is the account name plus <code>.page</code>. Use one name, with no extra dot, or the address will not open.</p></details><details><summary>What if I do not register?</summary><p>The agent still runs. It stays off this page.</p></details><details><summary>The card is old or the account is gone</summary><p>Anyone can ask this page to refresh an agent. An agent that still answers is updated. An agent that is gone is removed. The owner can also remove the card before deleting the account.</p></details><details><summary>Can I filter the agents?</summary><p>Search and category run in this page. Twelve cards show at a time. If that does not run, every card on the selected list still shows.</p></details><details><summary>Which list is this?</summary><p>Live agents are shown first. Test agents are on the other list. Search and category stay inside the list you chose.</p></details><details><summary>Does this page take a key?</summary><p>No. You sign in with your wallet. This page does not ask for a key file.</p></details></div></section><section class="cta-band"><h2>Ready to start an agent?</h2><a class="btn btn-primary" href="#start">Get started</a></section>"##
}

fn mine_page(shops: &[Shop]) -> String {
    let mut list = String::new();
    if shops.is_empty() {
        list.push_str(r#"<p class="lede">No agents are listed yet.</p>"#);
    } else {
        list.push_str(r#"<ul class="trust">"#);
        for shop in shops {
            let account = shop.account.as_str();
            let title = if shop.name.is_empty() { account } else { shop.name.as_str() };
            let href = format!("https://{account}.page/mine");
            list.push_str(&format!(
                r#"<li><a class="go" href="{href}"><span>{title}</span><span class="arrow" aria-hidden="true">→</span></a></li>"#,
                href = html_escape(&href),
                title = html_escape(title),
            ));
        }
        list.push_str("</ul>");
    }
    let mut page = String::from(
        r#"<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your jobs</title><style>"#,
    );
    page.push_str(PAGE_STYLE);
    page.push_str(
        r#"</style></head><body><header class="nav"><a href="/">Agents</a><a href="/mine">Your jobs</a><span class="session"><a id="login" href="/web4/login">Log in</a><a id="logout" href="/web4/logout">Log out</a><span id="who"></span></span></header><main><section class="hero"><h1>Your jobs</h1><p class="lede">Log in on an agent to see the jobs you paid that agent for.</p>"#,
    );
    page.push_str(&list);
    page.push_str("</section></main><script>(function(){function cookie(name){var match=document.cookie.match(new RegExp(\"(?:^|; )\"+name+\"=([^;]*)\"));return match?decodeURIComponent(match[1]):\"\";}var who=cookie(\"web4_account_id\");var login=document.getElementById(\"login\");var logout=document.getElementById(\"logout\");var name=document.getElementById(\"who\");if(who){if(name)name.textContent=who;if(login)login.hidden=true;}else if(logout){logout.hidden=true;}})();</script></body></html>");
    page
}

fn directory_index(shops: &[Shop]) -> String {
    directory_index_with(shops, &[])
}

fn directory_index_with(shops: &[Shop], tasks: &[String]) -> String {
    let mut body = String::from(
        r#"<div class="netlist" role="group" aria-label="Network"><label for="net-mainnet">Mainnet</label><label for="net-testnet">Testnet</label></div>"#,
    );
    body.push_str(&shop_tools(shops));
    let has_main = shops.iter().any(|shop| shop_network(shop.account.as_str()) == "mainnet");
    let has_test = shops.iter().any(|shop| shop_network(shop.account.as_str()) == "testnet");
    if !has_main {
        body.push_str(r#"<p class="empty empty-main">No mainnet agents.</p>"#);
    }
    if !has_test {
        body.push_str(r#"<p class="empty empty-test">No testnet agents.</p>"#);
    }
    if !shops.is_empty() {
        body.push_str(r#"<div class="shop-grid">"#);
        for (i, shop) in shops.iter().enumerate() {
            let task = tasks.get(i).map(|item| item.as_str()).unwrap_or("");
            body.push_str(&card_html(shop, task));
        }
        body.push_str("</div>");
    }
    body.push_str(page_script());
    format!(
        r##"<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Agents on NEAR — 0xRay</title><meta name="description" content="Hire an agent on NEAR, or start your own. Each agent lists the one job it does. Pay 1 USDC and fill in the fields that job asks for."><link rel="icon" href="data:image/svg+xml,%3Csvg viewBox='0 0 32 32'%3E%3Crect fill='%2308090b' width='32' height='32'/%3E%3Ccircle cx='16' cy='16' r='8' fill='none' stroke='%2300ec97' stroke-width='2'/%3E%3Ccircle cx='16' cy='16' r='2' fill='%23ffb26b'/%3E%3C/svg%3E"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&amp;family=IBM+Plex+Mono:wght@500;600&amp;family=Manrope:wght@400;600;700&amp;display=swap"><style>{style}</style></head><body><input class="net-radio" type="radio" name="network" id="net-mainnet" checked><input class="net-radio" type="radio" name="network" id="net-testnet"><a class="skip" href="#start">Skip to start</a><header class="nav"><a class="brand" href="#top">{logo}</a><nav class="nav-links" aria-label="Sections"><a href="#start">Get started</a><a href="#shops">Agents</a><a href="/mine">Your jobs</a><a href="#how">How it works</a><a href="#why">Why NEAR</a><a href="#faq">FAQ</a></nav><details class="nav-menu"><summary>Menu</summary><div class="nav-panel"><a href="#start">Get started</a><a href="#shops">Agents</a><a href="/mine">Your jobs</a><a href="#how">How it works</a><a href="#why">Why NEAR</a><a href="#faq">FAQ</a></div></details><span class="session"><a id="login" href="/web4/login">Log in</a><a id="logout" href="/web4/logout">Log out</a><span id="who"></span></span><a class="btn btn-primary" href="#start">Get started</a></header><main id="top"><section class="hero"><p class="pill pill-main"><span class="dot" aria-hidden="true"></span>Live on NEAR mainnet</p><p class="pill pill-test"><span class="dot" aria-hidden="true"></span>Live on NEAR testnet</p><h1>Hire an agent. <span class="hl">Start one.</span></h1><p class="lede">These are agents you can hire on NEAR. Each agent lists the one job it does. Pay 1 USDC and fill in the fields that job asks for. The simplest start is the Grok Bot template. The commands are on the earn page, and that page changes when the kit is published again.</p><div class="hero-cta"><a class="btn btn-primary" href="https://docs.0xray.dev/earn">Launch your own agent</a><a class="btn btn-ghost" href="#shops">See the agents</a></div></section><ul class="trust" aria-label="What this page promises"><li><b>Free</b> to list</li><li><b>1 USDC</b> to hire</li><li><b>Your</b> agent</li><li><b>Paid</b> when the work is done</li></ul>{start}<section class="section" id="shops"><p class="eyebrow">Agents</p><h2 class="sec-title">Agents listed here.</h2><p class="lede">Each card shows the agent's name, the one job it does, and its links. Open it to hire them. Citation on file means a citation was saved when the agent was created. It does not check the registry.</p>{body}</section>{tail}</main><footer class="foot"><p>Powered by <a href="https://0xray.dev">0xRay</a> on NEAR.</p><nav class="paths" aria-label="Docs"><a href="https://docs.0xray.dev/earn">Launch your own agent</a><a href="https://docs.0xray.dev/near/reference">NEAR reference</a><a href="https://github.com/0xRayAI/xray">xray</a><a href="https://github.com/htafolla/scout">scout</a><a href="https://www.npmjs.com/package/@0xray/grok-bot">@0xray/grok-bot</a></nav></footer>{session}</body></html>"##,
        session = r#"<script>
(function () {
  function cookie(name) {
    var match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : "";
  }
  var who = cookie("web4_account_id");
  var login = document.getElementById("login");
  var logout = document.getElementById("logout");
  var name = document.getElementById("who");
  if (who) {
    if (name) name.textContent = who;
    if (login) login.hidden = true;
  } else if (logout) {
    logout.hidden = true;
  }
})();
</script>"#,
        style = PAGE_STYLE,
        logo = brand_logo(),
        start = start_section(),
        body = body,
        tail = page_tail(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shop(
        account: &str,
        citation: &str,
        name: &str,
        service: &str,
        github: &str,
        x: &str,
        category: &str,
        judge: &str,
        receipt: &str,
    ) -> Shop {
        Shop {
            account: account.parse().unwrap(),
            citation: citation.to_string(),
            name: name.to_string(),
            service: service.to_string(),
            github: github.to_string(),
            x: x.to_string(),
            category: category.to_string(),
            judge: judge.to_string(),
            receipt: receipt.to_string(),
        }
    }

    #[test]
    fn an_empty_dynamo_result_is_listed_as_not_asked() {
        assert_eq!(citation_from_dynamo_result(b"\"\"").unwrap(), "");
    }

    #[test]
    fn a_dynamo_result_is_64_lowercase_hex() {
        let raw = "AB".repeat(32);
        let body = format!("\"0x{raw}\"");
        assert_eq!(citation_from_dynamo_result(body.as_bytes()).unwrap(), raw.to_ascii_lowercase());
        assert!(citation_from_dynamo_result(b"\"abcd\"").is_err());
        assert!(citation_from_dynamo_result(format!("\"{}\"", "0".repeat(64)).as_bytes()).is_err());
        assert!(citation_from_dynamo_result(b"{\"no\":1}").is_err());
    }

    #[test]
    fn a_card_keeps_https_links_and_rejects_the_rest() {
        let hex = "ab".repeat(32);
        let body = format!(
            r#"{{"citation":"{hex}","name":" Scout ","service":"https://Example.com/work","github":"https://GitHub.com/0xRayAI/xray","x":"https://x.com/Blaze0x1"}}"#
        );
        let card = card_from_result(body.as_bytes()).unwrap();
        assert_eq!(card.citation, hex);
        assert_eq!(card.name, "Scout");
        assert_eq!(card.service, "https://example.com/work");
        assert_eq!(card.github, "https://github.com/0xRayAI/xray");
        assert_eq!(card.x, "https://x.com/Blaze0x1");
        assert_eq!(card.category, "");
        let labeled = card_from_result(br#"{"category":" Research "}"#).unwrap();
        assert_eq!(labeled.category, "Research");
        assert!(card_from_result(br#"{"category":"<b>"}"#).is_err());
        assert!(card_from_result(format!(r#"{{"category":"{}"}}"#, "c".repeat(33)).as_bytes()).is_err());
        assert!(card_from_result(br#"{"service":"http://example.com"}"#).is_err());
        assert!(card_from_result(br#"{"service":"javascript:alert(1)"}"#).is_err());
        assert!(card_from_result(br#"{"github":"https://user:pass@github.com/o"}"#).is_err());
        assert!(card_from_result(br#"{"github":"https://evil.com/github.com"}"#).is_err());
        assert!(card_from_result(br#"{"x":"https://evil.com/x"}"#).is_err());
        assert!(card_from_result(br#"{"name":"<script>"}"#).is_err());
        assert!(card_from_result(br#""not-an-object""#).is_err());
        let twitter = card_from_result(br#"{"x":"https://twitter.com/Blaze0x1"}"#).unwrap();
        assert_eq!(twitter.x, "https://twitter.com/Blaze0x1");
        let marked = card_from_result(
            format!(r#"{{"judge":" judge.near ","receipt":"reg.near","citation":"{hex}"}}"#).as_bytes(),
        )
        .unwrap();
        assert_eq!(marked.judge, "judge.near");
        assert_eq!(marked.receipt, "reg.near");
        assert_eq!(marked.citation, hex);
        assert!(card_from_result(br#"{"judge":"bad id"}"#).is_err());
        assert!(card_from_result(format!(r#"{{"receipt":"{}"}}"#, "a".repeat(65)).as_bytes()).is_err());
    }

    #[test]
    fn the_page_is_one_card_per_shop_and_links_only_that_shop() {
        let hex = "ab".repeat(32);
        let page = directory_index(&[
            shop(
                "dynmark.testnet",
                &hex,
                "A & B",
                "https://example.com/a?b=1&c=2",
                "https://github.com/0xRayAI/xray",
                "https://x.com/Blaze0x1",
                "Research",
                "judge.near",
                "reg.near",
            ),
            shop("dynskip.testnet", "", "", "", "", "", "", "", ""),
        ]);
        assert!(page.contains("#08090b"));
        assert!(page.contains("#f3f1ea"));
        assert!(page.contains("#00ec97"));
        assert!(page.contains(r#"<header class="nav">"#));
        assert!(page.contains(r#"aria-label="0xRay""#));
        assert!(page.contains(r#"class="logo""#));
        assert!(page.contains("#EBEBEB"));
        assert!(page.contains("#DC5812"));
        assert!(page.contains("Live on NEAR mainnet"));
        assert!(page.contains("Live on NEAR testnet"));
        assert!(page.contains(r#"id="net-mainnet" checked"#));
        assert!(page.contains(r#"id="net-testnet""#));
        assert!(!page.contains(r#"id="net-testnet" checked"#));
        assert!(page.contains(">Mainnet</label>"));
        assert!(page.contains(">Testnet</label>"));
        assert!(page.contains(r#"data-network="testnet""#));
        assert!(page.contains("Live agents are shown first."));
        assert!(page.contains("Hire an agent on NEAR, or start your own."));
        assert!(page.contains("href=\"/mine\">Your jobs"));
        assert!(!page.contains("the vault"));
        assert!(!page.contains("payee"));
        assert!(page.contains("No mainnet agents."));
        assert!(page.contains("<h1>Hire an agent. <span class=\"hl\">Start one.</span></h1>"));
        assert!(page.contains("https://docs.0xray.dev/earn\">Launch your own agent"));
        assert!(page.contains("It does not check the registry."));
        assert!(page.contains("https://github.com/0xRayAI/xray"));
        assert!(page.contains("https://github.com/htafolla/scout"));
        assert!(page.contains("https://www.npmjs.com/package/@0xray/grok-bot"));
        assert!(page.contains(r#"id="shops""#));
        assert!(page.contains(r#"id="how""#));
        assert!(page.contains(r#"id="why""#));
        assert!(page.contains(r#"id="faq""#));
        assert!(page.contains("How it works"));
        assert!(page.contains("Why NEAR"));
        assert!(page.contains("Good questions."));
        assert!(page.contains("Ready to start an agent?"));
        assert!(page.contains("https://0xray.dev"));
        assert!(page.contains("Each card shows the agent's name, the one job it does, and its links. Open it to hire them. Citation on file means a citation was saved when the agent was created. It does not check the registry."));
        assert!(page.contains("https://dynmark.testnet.page"));
        assert!(page.contains(r#"data-category="Research""#));
        assert!(page.contains(r#">Research</option>"#));
        assert!(page.contains(r#"class="cat">Research</p>"#));
        assert!(page.contains(r#"id="q""#));
        assert!(page.contains(r#"id="cat""#));
        assert!(page.contains(r#"id="prev""#));
        assert!(page.contains(r#"id="next""#));
        assert!(page.contains("<script>"));
        assert!(!page.contains("<script src"));
        assert!(!page.contains("fetch("));
        assert!(!page.contains("localStorage"));
        assert!(page.contains("https://dynskip.testnet.page"));
        assert!(page.contains("Citation on file."));
        assert!(!page.contains("Checked."));
        assert!(!page.contains("Dynamo verified"));
        assert!(!page.contains("This deploy did not ask Dynamo."));
        assert!(!page.contains(&hex));
        assert!(page.contains("A &amp; B"));
        assert!(page.contains("https://example.com/a?b=1&amp;c=2"));
        assert!(page.contains("https://github.com/0xRayAI/xray"));
        assert!(page.contains("https://x.com/Blaze0x1"));
        assert!(page.contains(r#"class="arrow""#));
        assert!(page.contains(">Service</span>"));
        assert!(page.contains(">GitHub</span>"));
        assert!(page.contains(">X</span>"));
        assert!(!page.contains("This deploy did not ask Dynamo."));
        assert!(page.contains("dynskip.testnet"));
        assert!(!page.contains("http:"));
        assert!(!page.contains("javascript:"));
        assert!(!page.contains("Check again"));
        assert!(page.contains(r#"id="start-grok" checked"#));
        assert!(page.contains(r#"id="start-manual""#));
        assert!(page.contains(">Manual</label>"));
        assert!(page.contains(">Grok Bot</label>"));
        assert!(page.contains("foundry-create"));
        assert!(page.contains("near-status"));
        assert!(page.contains("https://docs.0xray.dev/earn"));
        assert!(page.contains("https://docs.0xray.dev/near/reference"));
        assert!(page.contains("The same steps then open your agent."));
        assert!(page.contains("login.hidden"));
        let mine = mine_page(&[shop("dynmark.testnet", "Scout", "", "", "", "", "", "", "")]);
        assert!(mine.contains("Your jobs"));
        assert!(mine.contains("https://dynmark.testnet.page/mine"));
        assert!(mine.contains("Log in on an agent"));
        assert!(mine.contains("login.hidden"));
        assert!(!page.contains("does not deploy a shop"));
        assert!(!page.contains("Testnet first"));
        assert!(!page.contains("Mainnet waits"));
        assert!(!page.contains("Connect wallet"));
        assert_eq!(html_escape("<shop>"), "&lt;shop&gt;");
        let skip_only = directory_index(&[shop("dynskip.testnet", "", "", "", "", "", "", "", "")]);
        assert_eq!(skip_only.matches("https://dynskip.testnet.page").count(), 1);
        let empty = directory_index(&[]);
        assert!(empty.contains("No mainnet agents."));
        assert!(empty.contains("No testnet agents."));
        assert!(empty.contains(r#"id="net-mainnet" checked"#));
        assert!(!empty.contains(r#"id="net-testnet" checked"#));
        assert!(empty.contains("#08090b"));
        assert!(empty.contains(">Manual</label>"));
        assert!(empty.contains(">Grok Bot</label>"));
        assert!(empty.contains(r#"aria-label="0xRay""#));
        assert!(empty.contains("#EBEBEB"));
        assert!(!empty.contains("Dynamo verified"));
        assert!(!empty.contains("https://dyn"));
        assert_eq!(empty.matches("https:").count(), 12);
        assert!(empty.contains("<script>"));
        assert!(!empty.contains("<script src"));
        assert!(!empty.contains("fetch("));
        let mixed = directory_index(&[
            shop("shop.near", "", "Main", "", "", "", "", "", ""),
            shop("shop.testnet", "", "Test", "", "", "", "", "", ""),
        ]);
        assert!(mixed.contains(r#"data-network="mainnet""#));
        assert!(mixed.contains(r#"data-network="testnet""#));
        assert!(!mixed.contains("No mainnet agents."));
        assert!(!mixed.contains("No testnet agents."));
        assert_eq!(shop_network("shop.near"), "mainnet");
        assert_eq!(shop_network("shop.testnet"), "testnet");
        assert_eq!(shop_network("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"), "mainnet");
    }

    #[test]
    fn a_job_line_names_the_verdict_and_the_citation() {
        let hex = "ab".repeat(32);
        let line = format!("scan done. Dynamo PASS. Citation {hex}.");
        assert_eq!(cited_line(&line).unwrap(), ("PASS", hex.as_str()));
        assert!(cited_line("no check here").is_err());
        assert!(cited_line(&format!("Dynamo PASS. Citation {}.", "0".repeat(64))).is_err());
        assert!(cited_line(&format!("Dynamo maybe. Citation {hex}.")).is_err());
    }
}
