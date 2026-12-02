//! One directory of mailbox shops.
//! A shop calls `register`, or any account calls it with that shop's id.
//! This contract calls `get_dynamo` on the shop and stores the answer.
//! `/` prints the stored rows. A shop that never registers is absent.
//! There is no admin method, no pause, and no fee.

use near_sdk::json_types::Base64VecU8;
use near_sdk::store::{LookupMap, Vector};
use near_sdk::{env, ext_contract, near, require, AccountId, BorshStorageKey, Gas, PanicOnDefault, Promise, PromiseResult};

const MAX_PAGE: u64 = 50;
const GAS_DYNAMO: Gas = Gas::from_tgas(20);
const GAS_CALLBACK: Gas = Gas::from_tgas(30);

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
trait MailboxDynamo {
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

    /// Calls `get_dynamo` on `mailbox` and stores the answer.
    /// An account that does not answer is left off the page.
    pub fn register(&mut self, mailbox: AccountId) -> Promise {
        require!(!self.listed.contains_key(&mailbox), "already listed");
        ext_mailbox::ext(mailbox.clone())
            .with_static_gas(GAS_DYNAMO)
            .get_dynamo()
            .then(
                Self::ext(env::current_account_id())
                    .with_static_gas(GAS_CALLBACK)
                    .on_registered(mailbox),
            )
    }

    #[private]
    pub fn on_registered(&mut self, mailbox: AccountId) {
        if self.listed.contains_key(&mailbox) {
            return;
        }
        let PromiseResult::Successful(bytes) = env::promise_result(0) else {
            return;
        };
        let Ok(citation) = citation_from_dynamo_result(&bytes) else {
            return;
        };
        self.listed.insert(mailbox.clone(), 1);
        self.shops.push(Shop { account: mailbox, citation });
    }

    pub fn get_shops(&self, from: u64, limit: u64) -> Vec<Shop> {
        let cap = limit.min(MAX_PAGE);
        self.shops.iter().skip(from as usize).take(cap as usize).cloned().collect()
    }

    pub fn web4_get(&self, request: Web4Request) -> Web4Response {
        let path = request.path.split('?').next().unwrap_or("/");
        if path == "/" || path.is_empty() {
            let shops = self.get_shops(0, MAX_PAGE);
            return Web4Response {
                content_type: "text/html; charset=utf-8".to_string(),
                status: 200,
                body: Base64VecU8::from(directory_index(&shops).into_bytes()),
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

fn directory_index(shops: &[Shop]) -> String {
    let mut rows = String::new();
    if shops.is_empty() {
        rows.push_str("<p>No shops.</p>");
    } else {
        rows.push_str("<ul>");
        for shop in shops {
            let account = html_escape(shop.account.as_str());
            if shop.citation.is_empty() {
                rows.push_str(&format!("<li>Shop {account}. This deploy did not ask Dynamo.</li>"));
            } else {
                let citation = html_escape(&shop.citation);
                rows.push_str(&format!(
                    "<li>Shop {account}. Dynamo verified. Citation {citation}.</li>"
                ));
            }
        }
        rows.push_str("</ul>");
    }
    format!(
        "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Directory</title></head><body>\
<h1>Directory</h1>\
<p>Each row is one mailbox. The mark is that deploy.</p>\
{rows}\
</body></html>"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shop(account: &str, citation: &str) -> Shop {
        Shop {
            account: account.parse().unwrap(),
            citation: citation.to_string(),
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
    fn the_page_lists_each_stored_shop_and_no_other_site() {
        let hex = "ab".repeat(32);
        let page = directory_index(&[
            shop("dynmark.testnet", &hex),
            shop("dynskip.testnet", ""),
        ]);
        assert!(page.contains("<h1>Directory</h1>"));
        assert!(page.contains("Each row is one mailbox. The mark is that deploy."));
        assert!(page.contains(&format!("Shop dynmark.testnet. Dynamo verified. Citation {hex}.")));
        assert!(page.contains("Shop dynskip.testnet. This deploy did not ask Dynamo."));
        assert_eq!(html_escape("<shop>"), "&lt;shop&gt;");
        assert!(!page.contains("https:"));
        assert!(!page.contains("http:"));
        let empty = directory_index(&[]);
        assert!(empty.contains("No shops."));
        assert!(!empty.contains("Dynamo verified"));
        assert!(!empty.contains("https:"));
    }
}
