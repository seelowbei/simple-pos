from ipaddress import IPv6Address, IPv6Network, ip_address

IPV6_NETWORK_BITS = 64


def limit_group(client_ip: str) -> str:
    """The addresses that share one limit. An IPv6 connection gets at least a whole /64.

    Raises `ValueError` if it is not an IP address.
    """
    address = ip_address(client_ip)
    if not isinstance(address, IPv6Address):
        return str(address)
    if address.ipv4_mapped:
        return str(address.ipv4_mapped)
    return str(IPv6Network((address, IPV6_NETWORK_BITS), strict=False))
