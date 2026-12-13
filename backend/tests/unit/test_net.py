import pytest

from app.net import resolve_client_ip

TRUSTED = ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "::1/128"]
CF_EDGE = "104.16.1.1"  # inside Cloudflare's published range


def ip(peer: str | None, xff: str | None = None, cf: str | None = None, **kw: bool) -> str:
    return resolve_client_ip(
        peer, xff, cf, trusted=TRUSTED, behind_cloudflare=kw.get("cf_on", False)
    )


def test_direct_visitor_is_the_socket_address() -> None:
    assert ip("203.0.113.9") == "203.0.113.9"
    assert ip("203.0.113.9", "1.2.3.4") == "203.0.113.9"  # untrusted peer: header is a lie


def test_no_address_at_all() -> None:
    assert ip(None) == "unknown"
    assert ip("not-an-ip") == "unknown"


def test_behind_a_trusted_proxy_the_forwarded_address_is_used() -> None:
    assert ip("172.18.0.2", "198.51.100.7") == "198.51.100.7"


def test_a_visitor_cannot_prepend_a_fake_address() -> None:
    # the proxy appended the real one on the right; the fake one on the left is ignored
    assert ip("172.18.0.2", "6.6.6.6, 198.51.100.7") == "198.51.100.7"


def test_our_own_proxies_in_the_chain_are_skipped() -> None:
    assert ip("172.18.0.2", "198.51.100.7, 10.0.0.5") == "198.51.100.7"


def test_junk_in_the_chain_is_not_believed() -> None:
    assert ip("172.18.0.2", "garbage") == "172.18.0.2"
    assert ip("172.18.0.2", "6.6.6.6, garbage, 198.51.100.7") == "198.51.100.7"


def test_cloudflare_header_is_only_believed_from_a_cloudflare_address() -> None:
    assert ip("172.18.0.2", CF_EDGE, "198.51.100.7", cf_on=True) == "198.51.100.7"
    # someone reached us without Cloudflare and invented the header
    assert ip("172.18.0.2", "203.0.113.50", "8.8.8.8", cf_on=True) == "203.0.113.50"
    # switched off: never read
    assert ip("172.18.0.2", CF_EDGE, "198.51.100.7", cf_on=False) == CF_EDGE
    # junk header from a real Cloudflare address: fall back to the Cloudflare address
    assert ip("172.18.0.2", CF_EDGE, "nope", cf_on=True) == CF_EDGE


@pytest.mark.parametrize("peer", ["::1", "127.0.0.1"])
def test_loopback_is_trusted(peer: str) -> None:
    assert ip(peer, "198.51.100.7") == "198.51.100.7"


def test_ipv6_visitors() -> None:
    assert ip("172.18.0.2", "2001:db8::7") == "2001:db8::7"
    assert ip("172.18.0.2", "2606:4700::1", "2001:db8::9", cf_on=True) == "2001:db8::9"
