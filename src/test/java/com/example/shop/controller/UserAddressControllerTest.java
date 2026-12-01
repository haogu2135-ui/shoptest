package com.example.shop.controller;

import com.example.shop.dto.UserAddressRequest;
import com.example.shop.entity.UserAddress;
import com.example.shop.module.user.AddressModule;
import com.example.shop.security.UserDetailsImpl;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class UserAddressControllerTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/controller/UserAddressController.java");

    @Test
    void userAddressControllerKeepsOwnerScopedAddressCrudContracts() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("@RequestMapping(\"/addresses\")"));
        assertTrue(source.contains("resolveAddressUserId(userId, authentication)"));
        assertTrue(source.contains("SecurityUtils.assertSelf(authentication, address.getUserId());"));
        assertTrue(source.contains("@Valid @RequestBody(required = false) UserAddressRequest request"));
        assertTrue(source.contains("throw new ResponseStatusException(HttpStatus.BAD_REQUEST, \"Address is required\")"));
        assertTrue(source.contains("request.toEntity(user.getId())"));
        assertTrue(source.contains("UserAddress saved = userAddressService.addAddress(address);"));
        assertTrue(!source.contains("userAddressService.getAddress(address.getId())"));
        assertTrue(source.contains("address.setIsDefault(request.getIsDefault() != null ? request.getIsDefault() : existing.getIsDefault());"));
        assertTrue(source.contains("userAddressService.setDefault(id);"));
        assertTrue(source.contains("UserAddressResponse::from"));
    }

    @Test
    void updateAddressHonorsExplicitIsDefaultAndPreservesExistingWhenOmitted() {
        AddressModule addressModule = mock(AddressModule.class);
        UserAddressController controller = new UserAddressController(addressModule);
        UserDetailsImpl principal = new UserDetailsImpl(
                12L, "buyer", "buyer@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        Authentication auth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());

        UserAddress existing = new UserAddress();
        existing.setId(5L);
        existing.setUserId(12L);
        existing.setIsDefault(false);
        when(addressModule.getAddress(5L)).thenReturn(existing);

        UserAddressRequest setDefaultReq = addressRequest(true);
        ResponseEntity<?> resTrue = controller.updateAddress(5L, setDefaultReq, auth);
        assertEquals(HttpStatus.OK, resTrue.getStatusCode());

        ArgumentCaptor<UserAddress> captor = ArgumentCaptor.forClass(UserAddress.class);
        verify(addressModule).updateAddress(captor.capture());
        assertTrue(Boolean.TRUE.equals(captor.getValue().getIsDefault()));

        existing.setIsDefault(true);
        AddressModule addressModule2 = mock(AddressModule.class);
        UserAddressController controller2 = new UserAddressController(addressModule2);
        when(addressModule2.getAddress(5L)).thenReturn(existing);

        ResponseEntity<?> resOmitted = controller2.updateAddress(5L, addressRequest(null), auth);
        assertEquals(HttpStatus.OK, resOmitted.getStatusCode());
        ArgumentCaptor<UserAddress> captor2 = ArgumentCaptor.forClass(UserAddress.class);
        verify(addressModule2).updateAddress(captor2.capture());
        assertTrue(Boolean.TRUE.equals(captor2.getValue().getIsDefault()));

        AddressModule addressModule3 = mock(AddressModule.class);
        UserAddressController controller3 = new UserAddressController(addressModule3);
        when(addressModule3.getAddress(5L)).thenReturn(existing);
        ResponseEntity<?> resFalse = controller3.updateAddress(5L, addressRequest(false), auth);
        assertEquals(HttpStatus.OK, resFalse.getStatusCode());
        ArgumentCaptor<UserAddress> captor3 = ArgumentCaptor.forClass(UserAddress.class);
        verify(addressModule3).updateAddress(captor3.capture());
        assertFalse(Boolean.TRUE.equals(captor3.getValue().getIsDefault()));
    }

    private UserAddressRequest addressRequest(Boolean isDefault) {
        UserAddressRequest req = new UserAddressRequest();
        req.setRecipientName("Ana");
        req.setPhone("5551234567");
        req.setRegion(List.of("CDMX", "Benito Juarez"));
        req.setPostalCode("03100");
        req.setDetailAddress("Av Insurgentes 123");
        req.setAddress("CDMX Benito Juarez 03100 Av Insurgentes 123");
        req.setIsDefault(isDefault);
        return req;
    }
}
