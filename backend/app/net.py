"""Who is really calling? The address a request comes from, decided in one place.

Behind a reverse proxy (Traefik) and Cloudflare, the socket address is the proxy, not the visitor.
Rules, so nobody can pretend to be someone else:
- X-Forwarded-For is only believed when the direct neighbour is one of TRUSTED_PROXY_CIDRS;
- we read it from the right and skip our own proxies; the first address that is not ours is the visitor;
- with BEHIND_CLOUDFLARE on, that visitor is a Cloudflare server, and only then is CF-Connecting-IP
  believed (a request that skipped Cloudflare cannot name its own address).
"""

import ipaddress
from functools import lru_cache

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
Network = ipaddress.IPv4Network | ipaddress.IPv6Network

# https://www.cloudflare.com/ips/ (rarely changes; check it now and then)
CLOUDFLARE_CIDRS = (
    "173.245.48.0/20",
    "103.21.244.0/22",
    "103.22.200.0/22",
    "103.31.4.0/22",
    "141.101.64.0/18",
    "108.162.192.0/18",
    "190.93.240.0/20",
    "188.114.96.0/20",
    "197.234.240.0/22",
    "198.41.128.0/17",
    "162.158.0.0/15",
    "104.16.0.0/13",
    "104.24.0.0/14",
    "172.64.0.0/13",
    "131.0.72.0/22",
    "2400:cb00::/32",
    "2606:4700::/32",
    "2803:f800::/32",
    "2405:b500::/32",
    "2405:8100::/32",
    "2a06:98c0::/29",
    "2c0f:f248::/32",
)


@lru_cache
def _networks(cidrs: tuple[str, ...]) -> tuple[Network, ...]:
    return tuple(ipaddress.ip_network(c, strict=False) for c in cidrs)


def _parse(value: str | None) -> IPAddress | None:
    if not value:
        return None
    try:
        return ipaddress.ip_address(value.strip())
    except ValueError:
        return None


def _in(ip: IPAddress, nets: tuple[Network, ...]) -> bool:
    return any(ip.version == n.version and ip in n for n in nets)


def resolve_client_ip(
    peer: str | None,
    forwarded_for: str | None,
    cf_connecting_ip: str | None,
    *,
    trusted: list[str],
    behind_cloudflare: bool = False,
) -> str:
    peer_ip = _parse(peer)
    if peer_ip is None:
        return "unknown"
    ours = _networks(tuple(trusted))
    if not _in(peer_ip, ours) or not forwarded_for:
        return str(peer_ip)

    visitor: IPAddress = peer_ip
    for part in reversed(forwarded_for.split(",")):
        hop = _parse(part)
        if hop is None:
            break  # junk in the chain: believe nothing further left
        visitor = hop
        if not _in(hop, ours):
            break

    if behind_cloudflare and _in(visitor, _networks(CLOUDFLARE_CIDRS)):
        real = _parse(cf_connecting_ip)
        if real is not None:
            return str(real)
    return str(visitor)
