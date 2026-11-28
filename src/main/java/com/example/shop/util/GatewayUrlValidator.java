package com.example.shop.util;

import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class GatewayUrlValidator {
    private static final Logger log = LoggerFactory.getLogger(GatewayUrlValidator.class);
    private static final Set<String> LOCAL_HOST_NAMES = Set.of("localhost", "0.0.0.0", "::1", "::");
    private static final Pattern IPV4_LITERAL_PATTERN = Pattern.compile("\\d+\\.\\d+\\.\\d+\\.\\d+");

    @FunctionalInterface
    interface HostResolver {
        InetAddress[] resolveAll(String host) throws UnknownHostException;
    }

    private GatewayUrlValidator() {
    }

    public static String requireOutboundHttpUrl(String value, boolean allowLocal, String label) {
        return requireOutboundHttpUrl(value, allowLocal, label, InetAddress::getAllByName);
    }

    static String requireOutboundHttpUrl(String value, boolean allowLocal, String label, HostResolver hostResolver) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isEmpty()) {
            throw new IllegalStateException(label + " is not configured");
        }
        URI uri;
        try {
            uri = new URI(normalized);
        } catch (URISyntaxException e) {
            throw new IllegalStateException(label + " is invalid");
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"https".equals(scheme) && !"http".equals(scheme)) {
            throw new IllegalStateException(label + " must use http or https");
        }
        if (uri.getUserInfo() != null) {
            throw new IllegalStateException(label + " must not include credentials");
        }
        String host = uri.getHost();
        String normalizedHost = host == null ? "" : host.trim();
        if (normalizedHost.isEmpty()) {
            throw new IllegalStateException(label + " host is required");
        }
        boolean localOrPrivateHost = isLocalOrPrivateHost(normalizedHost);
        if ("http".equals(scheme) && (!allowLocal || !localOrPrivateHost)) {
            throw new IllegalStateException(label + " must use https unless explicitly using a local development gateway");
        }
        if (!allowLocal && localOrPrivateHost) {
            throw new IllegalStateException(label + " host is not allowed");
        }
        if (!allowLocal && !isIpLiteral(stripBrackets(normalizedHost.toLowerCase(Locale.ROOT)))) {
            verifyResolvedPublicAddresses(normalizedHost, label, hostResolver);
        }
        return uri.toString();
    }

    public static boolean isLocalOrPrivateHost(String host) {
        String trimmedHost = host == null ? "" : host.trim();
        if (trimmedHost.isEmpty()) {
            return true;
        }
        String normalized = stripTrailingDots(stripBrackets(trimmedHost.toLowerCase(Locale.ROOT)));
        if (normalized.isEmpty()) {
            return true;
        }
        if (LOCAL_HOST_NAMES.contains(normalized)) {
            return true;
        }
        if (normalized.endsWith(".localhost") || normalized.endsWith(".local") || normalized.endsWith(".internal")) {
            return true;
        }
        if (isIpLiteral(normalized)) {
            try {
                InetAddress address = InetAddress.getByName(normalized);
                return isBlockedAddress(address);
            } catch (Exception ex) {
                log.debug("Unable to parse IP literal while checking local gateway host: {}; reason={}",
                        normalized, ex.getMessage());
                return true;
            }
        }
        return !normalized.contains(".");
    }

    private static void verifyResolvedPublicAddresses(String host, String label, HostResolver hostResolver) {
        String normalized = stripTrailingDots(stripBrackets(host.toLowerCase(Locale.ROOT)));
        InetAddress[] addresses;
        try {
            addresses = hostResolver.resolveAll(normalized);
        } catch (UnknownHostException ex) {
            throw new IllegalStateException(label + " host could not be resolved", ex);
        }
        if (addresses == null || addresses.length == 0) {
            throw new IllegalStateException(label + " host could not be resolved");
        }
        for (InetAddress address : addresses) {
            if (isBlockedAddress(address)) {
                throw new IllegalStateException(label + " host is not allowed");
            }
        }
    }

    static boolean isBlockedAddress(InetAddress address) {
        if (address == null) {
            return true;
        }
        if (address.isAnyLocalAddress()
                || address.isLoopbackAddress()
                || address.isLinkLocalAddress()
                || address.isSiteLocalAddress()
                || address.isMulticastAddress()) {
            return true;
        }
        byte[] raw = address.getAddress();
        if (raw == null) {
            return true;
        }
        if (raw.length == 4) {
            return isBlockedIpv4Bytes(raw[0] & 0xFF, raw[1] & 0xFF);
        }
        if (raw.length == 16) {
            int first = raw[0] & 0xFF;
            if ((first & 0xFE) == 0xFC) {
                return true;
            }
            if (isIpv4MappedIpv6(raw)) {
                return isBlockedIpv4Bytes(raw[12] & 0xFF, raw[13] & 0xFF);
            }
        }
        return false;
    }

    private static boolean isBlockedIpv4Bytes(int first, int second) {
        return first == 0
                || first == 10
                || (first == 100 && second >= 64 && second <= 127)
                || first == 127
                || (first == 169 && second == 254)
                || (first == 172 && second >= 16 && second <= 31)
                || (first == 192 && second == 168)
                || first >= 224;
    }

    private static boolean isIpv4MappedIpv6(byte[] raw) {
        for (int index = 0; index < 10; index++) {
            if (raw[index] != 0) {
                return false;
            }
        }
        return (raw[10] & 0xFF) == 0xFF && (raw[11] & 0xFF) == 0xFF;
    }

    private static String stripBrackets(String value) {
        if (value.startsWith("[") && value.endsWith("]")) {
            return value.substring(1, value.length() - 1);
        }
        return value;
    }

    private static String stripTrailingDots(String value) {
        String current = value;
        while (current.endsWith(".")) {
            current = current.substring(0, current.length() - 1);
        }
        return current;
    }

    private static boolean isIpLiteral(String host) {
        return host.contains(":") || IPV4_LITERAL_PATTERN.matcher(host).matches();
    }
}
