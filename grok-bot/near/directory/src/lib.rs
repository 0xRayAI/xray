//! One directory of mailbox shops.
//! A shop calls `register`, or any account calls it with that shop's id.
//! This contract calls `get_card` on the shop and stores the answer.
//! A shop with no `get_card` is stored from `get_dynamo`, and the name and links stay blank.
//! `/` prints one card per stored shop. A shop that never registers is absent.
//! There is no admin method, no pause, and no fee.

use near_sdk::json_types::Base64VecU8;
use near_sdk::store::{LookupMap, Vector};
use near_sdk::{env, ext_contract, near, require, AccountId, BorshStorageKey, Gas, PanicOnDefault, Promise, PromiseResult};

const MAX_PAGE: u64 = 50;
const MAX_NAME: usize = 48;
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
}

struct CardFields {
    citation: String,
    name: String,
    service: String,
    github: String,
    x: String,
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
            },
        );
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

    fn store(&mut self, mailbox: AccountId, fields: CardFields) {
        self.listed.insert(mailbox.clone(), 1);
        self.shops.push(Shop {
            account: mailbox,
            citation: fields.citation,
            name: fields.name,
            service: fields.service,
            github: fields.github,
            x: fields.x,
        });
    }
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
    })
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

const PAGE_STYLE: &str = r#":root{color-scheme:dark;--bg:#08090b;--surface:#111317;--surface-2:#171a1f;--ink:#f3f1ea;--muted:#9a9fa8;--line:#22262d;--accent:#00ec97;--accent-ink:#04150e;--warm:#ffb26b;--display:"Bricolage Grotesque",Georgia,serif;--read:"Manrope",system-ui,sans-serif;--stamp:"IBM Plex Mono",ui-monospace,monospace;--radius:22px}*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--read);font-size:17px;line-height:1.55}body{min-height:100vh;background:radial-gradient(600px 380px at 78% 8%,rgba(0,236,151,.18),transparent 70%),radial-gradient(520px 340px at 12% 30%,rgba(255,178,107,.12),transparent 70%),var(--bg)}.wrap{max-width:880px;margin:0 auto;padding:48px 20px 80px}.eyebrow{margin:0;font-family:var(--stamp);font-size:12px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}h1{margin:12px 0 0;font-family:var(--display);font-weight:800;font-size:clamp(34px,4.6vw,60px);letter-spacing:-.04em;line-height:1;max-width:18ch}.lede{max-width:40rem;margin:16px 0 0;color:var(--muted)}.cards{display:grid;gap:16px;margin-top:36px}.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:22px 24px;display:grid;gap:8px}.card h2{margin:0;font-family:var(--display);font-weight:800;font-size:28px;letter-spacing:-.02em;line-height:1.1}.card h2 a{color:var(--ink);text-decoration:none}.card h2 a:hover{color:var(--accent)}.account{margin:0;font-family:var(--stamp);font-size:13px;color:var(--muted)}.cite{margin:0;font-family:var(--stamp);font-size:12px;color:var(--muted);word-break:break-all}.quiet{margin:0;color:var(--muted)}.links{margin:0;display:flex;flex-wrap:wrap;gap:14px}.links a{font-family:var(--stamp);font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--accent);text-decoration:none}.empty{margin-top:36px;color:var(--muted)}"#;

fn push_link(out: &mut String, url: &str, label: &str) {
    if url.is_empty() {
        return;
    }
    out.push_str(&format!(
        r#"<a href="{href}">{label}</a>"#,
        href = html_escape(url),
        label = label,
    ));
}

fn card_html(shop: &Shop) -> String {
    let account_raw = shop.account.as_str();
    let account = html_escape(account_raw);
    let href = html_escape(&format!("https://{account_raw}.page"));
    let title = if shop.name.is_empty() { account.clone() } else { html_escape(&shop.name) };
    let account_line = if shop.name.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="account">{account}</p>"#)
    };
    let mark = if shop.citation.is_empty() {
        r#"<p class="eyebrow">Mailbox</p><p class="quiet">This deploy did not ask Dynamo.</p>"#.to_string()
    } else {
        format!(
            r#"<p class="eyebrow">Dynamo verified</p><p class="cite">{citation}</p>"#,
            citation = html_escape(&shop.citation)
        )
    };
    let mut anchors = String::new();
    push_link(&mut anchors, &shop.service, "Service");
    push_link(&mut anchors, &shop.github, "GitHub");
    push_link(&mut anchors, &shop.x, "X");
    let links = if anchors.is_empty() {
        String::new()
    } else {
        format!(r#"<p class="links">{anchors}</p>"#)
    };
    format!(r#"<article class="card">{mark}<h2><a href="{href}">{title}</a></h2>{account_line}{links}</article>"#)
}

fn directory_index(shops: &[Shop]) -> String {
    let body = if shops.is_empty() {
        r#"<p class="empty">No shops.</p>"#.to_string()
    } else {
        let mut cards = String::from(r#"<div class="cards">"#);
        for shop in shops {
            cards.push_str(&card_html(shop));
        }
        cards.push_str("</div>");
        cards
    };
    format!(
        "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Directory</title><style>{style}</style></head><body><main class=\"wrap\"><p class=\"eyebrow\">Directory</p><h1>Shops that registered.</h1><p class=\"lede\">Each card is one mailbox. The mark is that deploy.</p>{body}</main></body></html>",
        style = PAGE_STYLE,
        body = body,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shop(account: &str, citation: &str, name: &str, service: &str, github: &str, x: &str) -> Shop {
        Shop {
            account: account.parse().unwrap(),
            citation: citation.to_string(),
            name: name.to_string(),
            service: service.to_string(),
            github: github.to_string(),
            x: x.to_string(),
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
        assert!(card_from_result(br#"{"service":"http://example.com"}"#).is_err());
        assert!(card_from_result(br#"{"service":"javascript:alert(1)"}"#).is_err());
        assert!(card_from_result(br#"{"github":"https://user:pass@github.com/o"}"#).is_err());
        assert!(card_from_result(br#"{"github":"https://evil.com/github.com"}"#).is_err());
        assert!(card_from_result(br#"{"x":"https://evil.com/x"}"#).is_err());
        assert!(card_from_result(br#"{"name":"<script>"}"#).is_err());
        assert!(card_from_result(br#""not-an-object""#).is_err());
        let twitter = card_from_result(br#"{"x":"https://twitter.com/Blaze0x1"}"#).unwrap();
        assert_eq!(twitter.x, "https://twitter.com/Blaze0x1");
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
            ),
            shop("dynskip.testnet", "", "", "", "", ""),
        ]);
        assert!(page.contains("#08090b"));
        assert!(page.contains("#f3f1ea"));
        assert!(page.contains("#00ec97"));
        assert!(page.contains(r#"<p class="eyebrow">Directory</p>"#));
        assert!(page.contains("<h1>Shops that registered.</h1>"));
        assert!(page.contains("Each card is one mailbox. The mark is that deploy."));
        assert!(page.contains("https://dynmark.testnet.page"));
        assert!(page.contains("https://dynskip.testnet.page"));
        assert!(page.contains("Dynamo verified"));
        assert!(page.contains(&hex));
        assert!(page.contains("A &amp; B"));
        assert!(page.contains("https://example.com/a?b=1&amp;c=2"));
        assert!(page.contains("https://github.com/0xRayAI/xray"));
        assert!(page.contains("https://x.com/Blaze0x1"));
        assert!(page.contains(">Service</a>"));
        assert!(page.contains(">GitHub</a>"));
        assert!(page.contains(">X</a>"));
        assert!(page.contains("This deploy did not ask Dynamo."));
        assert!(page.contains("dynskip.testnet"));
        assert!(!page.contains("http:"));
        assert!(!page.contains("javascript:"));
        assert!(!page.contains("<script"));
        assert!(!page.contains("Check again"));
        assert_eq!(html_escape("<shop>"), "&lt;shop&gt;");
        let skip_only = directory_index(&[shop("dynskip.testnet", "", "", "", "", "")]);
        assert_eq!(skip_only.matches("https:").count(), 1);
        let empty = directory_index(&[]);
        assert!(empty.contains("No shops."));
        assert!(empty.contains("#08090b"));
        assert!(!empty.contains("Dynamo verified"));
        assert!(!empty.contains("https:"));
        assert!(!empty.contains("<script"));
    }
}
