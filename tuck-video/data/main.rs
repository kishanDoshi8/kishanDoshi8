use serde_json::{Map, Value, json};
use std::time::SystemTime;
use tuck_core::{abbrev::Abbreviations, close::close_matches, detect::detect, key::Key, parse::{Expiry, parse_save_input},
    picks::Picks, query::parse_query, search::search, store::Entry, suggest::{Reason, suggest}};
fn count(n: usize) -> String { if n == 1 { "1 item".into() } else { format!("{n} items") } }
fn main() {
    let items = [
        ("postgres.local.password", "fake-password-123"), ("postgres.local.host", "192.0.2.10:5432"),
        ("postgres.prod.password", "fake-password-456"), ("postgres.prod.url", "postgres://app:fake-password-456@203.0.113.20:5432/shop"),
        ("postgres.prod.connect", "psql -h 203.0.113.20 -U app shop"),
        ("acme.staging.client_id", "00000000-0000-4000-8000-000000000042"), ("acme.staging.api_url", "https://staging.example.com/api"),
        ("acme.staging.admin_email", "admin@example.com"), ("*acme.staging.access_token", "fake-access-token-for-screenshots"),
        ("stripe.test.secret_key", "fake-stripe-test-key-123"), ("stripe.test.publishable_key", "fake-stripe-publishable-key-123"),
        ("github.work.token", "fake-github-token-123"), ("aws.dev.access_key_id", "FAKEACCESSKEYID123"), ("aws.dev.region", "eu-west-1"),
        ("ssh.bastion.connect", "ssh deploy@203.0.113.7"), ("vpn.office.host", "198.51.100.4"), ("ssh.bastion.host", "203.0.113.7"),
        ("k8s.prod.api_server", "203.0.113.30:6443"), ("redis.local.host", "127.0.0.1:6379"), ("dns.office.ipv6", "2001:db8::53"),
        ("docker.registry.url", "https://registry.example.com"), ("smtp.test.host", "smtp.example.com:587"), ("wifi.office.password", "fake-wifi-password"),
    ];
    let (ab, now) = (Abbreviations::default(), SystemTime::now());
    let entry = |k: &str, v: &str| { let r = parse_save_input(k).unwrap(); let kind = detect(v); let s = r.is_secret(v, kind, &ab); Entry::new(r.key, v, kind, s) };
    let mut entries: Vec<Entry> = items.iter().map(|(k, v)| entry(k, v)).collect();
    let expired = |e: &Entry| e.key.to_string() == "acme.staging.access_token";
    let keys: Vec<Key> = entries.iter().map(|e| e.key.clone()).collect();
    let mut save = Map::new();
    for (full, value) in [("acme.staging.db_password", "fake-password-789"), ("k8s.prod.restart_api @30d", "kubectl rollout restart deployment/api -n prod")] {
        let kind = detect(value);
        for n in 0..=full.len() {
            let input = &full[..n];
            let mut c = json!({"key": null, "error": null, "kind": kind.filter_name(), "secret": ab.is_secret_value(value, kind),
                "expiry": null, "expiryDate": null, "aliases": [], "existing": null, "suggestions": []});
            if !input.trim().is_empty() {
                match parse_save_input(input) {
                    Ok(r) => { c["secret"] = json!(r.is_secret(value, kind, &ab)); c["key"] = json!(r.key.to_string());
                        if let Some(Expiry::After(_)) = r.expiry { c["expiry"] = json!(format!("expires in {}", input.split('@').nth(1).unwrap())); } }
                    Err(e) => c["error"] = json!(e.to_string()),
                }
                let typed = input.split(['@', '#']).next().unwrap().trim();
                c["suggestions"] = suggest(typed, &keys, &ab, kind, c["secret"].as_bool().unwrap()).into_iter().map(|s| {
                    let (note, kind) = match s.reason {
                        Reason::Parent { items } => (count(items), "parent"),
                        Reason::Close { typed, items, new_topic } => { let i = if new_topic { format!("instead of new topic {typed}") } else { format!("instead of {typed}") };
                            (if items == 0 { i } else { format!("{i} · {}", count(items)) }, "close") }
                        Reason::SiblingField { sibling } => (format!("{sibling} has it"), "field"),
                        Reason::TypeField => ("fits this value".into(), "field") };
                    json!({"key": s.key, "note": note, "kind": kind}) }).collect();
            }
            save.insert(input.into(), c);
        }
    }
    entries.push(entry("acme.staging.db_password", "fake-password-789"));
    let row = |e: &Entry, h: &Vec<Vec<usize>>| json!({"key": e.key.to_string(), "highlights": h, "kind": e.kind.filter_name(), "secret": e.secret,
        "expired": expired(e), "preview": (!e.secret).then(|| e.value.to_string()), "pickedFor": null});
    let mut found = Map::new();
    let mut run = |text: &str| {
        let q = parse_query(text).unwrap();
        let hits = search(&q, &entries, &ab, &Picks::default(), now);
        let close: Vec<Value> = close_matches(&q, &entries, &ab, &hits, now).iter().map(|c| { let mut r = row(c.entry, &c.highlights); r["loose"] = json!(c.loose); r["unmatched"] = json!(c.left_over); r }).collect();
        let kinds: Vec<_> = q.kinds.iter().map(|k| k.filter_name()).collect();
        found.insert(text.into(), json!({"items": hits.iter().map(|h| row(h.entry, &h.highlights)).collect::<Vec<_>>(), "close": close, "filters": kinds}));
    };
    for n in 0..="stag db".len() { run(&"stag db"[..n]); }
    run("ip:");
    println!("{}", json!({"save": save, "search": found}));
}
