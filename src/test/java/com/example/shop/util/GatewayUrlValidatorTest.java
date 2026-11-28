package com.example.shop.util;

import org.junit.jupiter.api.Test;

import java.net.InetAddress;
import java.net.UnknownHostException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GatewayUrlValidatorTest {
    @Test
    void rejectsLocalAndPrivateIpv6GatewayUrlsByDefault() {
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("http://[::1]/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("http://[0:0:0:0:0:0:0:1]/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("http://[fd00::1]/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("http://[fe80::1]/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("http://[::ffff:127.0.0.1]/pay", false, "Create payment URL"));
    }

    @Test
    void acceptsPublicGatewayUrlAndAllowsLocalOnlyWhenExplicitlyEnabled() throws Exception {
        InetAddress publicIp = InetAddress.getByName("93.184.216.34");
        assertEquals(
                "https://payments.example.com/pay",
                GatewayUrlValidator.requireOutboundHttpUrl(
                        "https://payments.example.com/pay",
                        false,
                        "Create payment URL",
                        host -> new InetAddress[]{publicIp})
        );
        assertEquals(
                "https://93.184.216.34/pay",
                GatewayUrlValidator.requireOutboundHttpUrl("https://93.184.216.34/pay", false, "Create payment URL")
        );
        assertEquals(
                "http://[::1]/pay",
                GatewayUrlValidator.requireOutboundHttpUrl("http://[::1]/pay", true, "Create payment URL")
        );
    }

    @Test
    void rejectsPublicHttpGatewayUrlsEvenWhenLocalGatewaysAreEnabled() {
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("http://payments.example.com/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("http://payments.example.com/pay", true, "Create payment URL"));
    }

    @Test
    void rejectsZeroNetworkCgnatMulticastAndSingleLabelInternalHosts() {
        assertTrue(GatewayUrlValidator.isLocalOrPrivateHost("0.0.0.1"));
        assertTrue(GatewayUrlValidator.isLocalOrPrivateHost("100.64.0.1"));
        assertTrue(GatewayUrlValidator.isLocalOrPrivateHost("100.127.255.254"));
        assertTrue(GatewayUrlValidator.isLocalOrPrivateHost("224.0.0.1"));
        assertTrue(GatewayUrlValidator.isLocalOrPrivateHost("redis"));
        assertTrue(GatewayUrlValidator.isLocalOrPrivateHost("metadata.google.internal"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("https://0.0.0.1/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("https://100.64.0.1/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("https://224.0.0.1/pay", false, "Create payment URL"));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl("https://redis/pay", false, "Create payment URL"));
    }

    @Test
    void rejectsDomainResolvingToPrivateOrReservedAddress() throws Exception {
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        InetAddress cgnat = InetAddress.getByName("100.64.0.10");
        InetAddress metadata = InetAddress.getByName("169.254.169.254");
        InetAddress publicIp = InetAddress.getByName("93.184.216.34");

        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl(
                        "https://rebind.example.com/pay",
                        false,
                        "Create payment URL",
                        host -> new InetAddress[]{publicIp, loopback}));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl(
                        "https://cgnat.example.com/pay",
                        false,
                        "Create payment URL",
                        host -> new InetAddress[]{cgnat}));
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl(
                        "https://meta.example.com/pay",
                        false,
                        "Create payment URL",
                        host -> new InetAddress[]{metadata}));
    }

    @Test
    void failsClosedWhenOutboundHostCannotBeResolved() {
        assertThrows(IllegalStateException.class,
                () -> GatewayUrlValidator.requireOutboundHttpUrl(
                        "https://unresolvable.example.com/pay",
                        false,
                        "Create payment URL",
                        host -> {
                            throw new UnknownHostException(host);
                        }));
    }
}
