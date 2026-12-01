package com.example.shop.config;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestTemplate;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;

class HttpClientConfigTest {

    @Test
    void restTemplateDoesNotFollowHttpRedirects() throws Exception {
        AtomicInteger internalHits = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        int port = server.getAddress().getPort();
        server.createContext("/redirect", exchange -> {
            exchange.getResponseHeaders().set("Location", "http://127.0.0.1:" + port + "/internal-metadata");
            exchange.sendResponseHeaders(302, -1);
            exchange.close();
        });
        server.createContext("/internal-metadata", exchange -> {
            internalHits.incrementAndGet();
            byte[] body = "secret".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            RestTemplate restTemplate = HttpClientConfig.restTemplateWithTimeouts(2000, 2000);
            ResponseEntity<String> response = restTemplate.getForEntity(
                    "http://127.0.0.1:" + port + "/redirect",
                    String.class
            );

            assertEquals(HttpStatus.FOUND, response.getStatusCode());
            assertEquals(0, internalHits.get());
        } finally {
            server.stop(0);
        }
    }
}
