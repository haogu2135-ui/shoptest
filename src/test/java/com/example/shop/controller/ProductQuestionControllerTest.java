package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.dto.MyProductQuestionResponse;
import com.example.shop.entity.ProductQuestion;
import com.example.shop.module.catalog.ProductQuestionModule;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ProductQuestionControllerTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/controller/ProductQuestionController.java");

    private final ProductQuestionModule questionModule = mock(ProductQuestionModule.class);
    private final MockMvc mockMvc = MockMvcBuilders
            .standaloneSetup(new ProductQuestionController(questionModule))
            .setControllerAdvice(new GlobalApiExceptionHandler(
                    new ApiErrorResponseFactory(),
                    mock(SystemAlertService.class)))
            .build();

    @Test
    void productQuestionControllerKeepsPublicReadAndAuthenticatedAskAndMyHistoryContracts() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("@RequestMapping(\"/product-questions\")"));
        assertTrue(source.contains("@GetMapping(\"/product/{productId}\")"));
        assertTrue(source.contains("@GetMapping(\"/me\")"));
        assertTrue(source.contains("questionService.getPublicByProductId(productId)"));
        assertTrue(source.contains("@PostMapping(\"/product/{productId}\")"));
        assertTrue(source.contains("@Valid @RequestBody(required = false) ProductQuestionCreateRequest body"));
        assertTrue(source.contains("SecurityUtils.requireUser(authentication).getId()"));
        assertTrue(source.contains("body == null ? null : body.getQuestion()"));
        assertTrue(source.contains("ProductQuestionPublicResponse.from(question, productId)"));
    }

    @Test
    void getMyQuestionsReturnsPagedQuestionHistory() throws Exception {
        MyProductQuestionResponse row = new MyProductQuestionResponse();
        row.setId(15L);
        row.setProductId(7L);
        row.setProductName("Ceramic Feeder");
        row.setProductImageUrl("/uploads/feeder.png");
        row.setQuestion("Is this dishwasher safe?");
        row.setAnswer("Yes, top rack.");
        row.setCreatedAt(LocalDateTime.of(2026, 5, 1, 10, 0));

        when(questionModule.getMyQuestions(9L, 0, 20)).thenReturn(List.of(row));
        when(questionModule.countMyQuestions(9L)).thenReturn(1L);

        mockMvc.perform(get("/product-questions/me")
                        .principal(userAuthentication(9L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(15))
                .andExpect(jsonPath("$.items[0].productId").value(7))
                .andExpect(jsonPath("$.items[0].productName").value("Ceramic Feeder"))
                .andExpect(jsonPath("$.items[0].question").value("Is this dishwasher safe?"))
                .andExpect(jsonPath("$.items[0].answer").value("Yes, top rack."))
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.totalPages").value(1));
    }

    @Test
    void askQuestionValidatesBlankAndOverlongQuestionDto() throws Exception {
        mockMvc.perform(post("/product-questions/product/7")
                        .principal(userAuthentication(9L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"   \"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/product-questions/product/7")
                        .principal(userAuthentication(9L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"" + "a".repeat(1001) + "\"}"))
                .andExpect(status().isBadRequest());

        verify(questionModule, never()).ask(org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.any());

        ProductQuestion created = new ProductQuestion();
        created.setId(21L);
        created.setQuestion("Fits small cats?");
        when(questionModule.ask(7L, 9L, "Fits small cats?")).thenReturn(created);

        mockMvc.perform(post("/product-questions/product/7")
                        .principal(userAuthentication(9L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"Fits small cats?\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(21))
                .andExpect(jsonPath("$.question").value("Fits small cats?"));
    }

    private Authentication userAuthentication(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId,
                "mia",
                "mia@example.com",
                "ACTIVE",
                "encoded-password",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
