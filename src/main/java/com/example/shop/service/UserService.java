package com.example.shop.service;

import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.dto.OrderItemCustomerResponse;
import com.example.shop.dto.SupportSessionCustomerResponse;
import com.example.shop.dto.UserAddressResponse;
import com.example.shop.dto.UserAdminSummaryResponse;
import com.example.shop.dto.UserCouponResponse;
import com.example.shop.entity.LoyaltyAccount;
import com.example.shop.entity.LoyaltyLedger;
import com.example.shop.entity.Notification;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.PetProfile;
import com.example.shop.entity.SavedCartItem;
import com.example.shop.entity.StockAlert;
import com.example.shop.entity.SupportSession;
import com.example.shop.entity.User;
import com.example.shop.entity.UserAddress;
import com.example.shop.entity.UserCoupon;
import com.example.shop.entity.Wishlist;
import com.example.shop.module.user.UserModule;
import com.example.shop.repository.CartItemMapper;
import com.example.shop.repository.LoyaltyAccountRepository;
import com.example.shop.repository.LoyaltyLedgerRepository;
import com.example.shop.repository.NotificationMapper;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.SavedCartItemRepository;
import com.example.shop.repository.StockAlertRepository;
import com.example.shop.repository.SupportSessionMapper;
import com.example.shop.repository.UserAddressMapper;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.WishlistMapper;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import com.example.shop.util.ReviewImageUrlCodec;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import lombok.extern.slf4j.Slf4j;
import lombok.RequiredArgsConstructor;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
@Slf4j
public class UserService implements UserModule {
    public static final String REGISTRATION_ACCOUNT_DETAILS_UNAVAILABLE_MESSAGE =
            UserModule.REGISTRATION_ACCOUNT_DETAILS_UNAVAILABLE_MESSAGE;

    private static final int USER_PHONE_MAX_CHARS = 20;
    private static final int PASSWORD_MIN_CHARS = 12;
    private static final int PASSWORD_MAX_CHARS = 128;
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$", Pattern.CASE_INSENSITIVE);
    private static final Set<String> COMMON_PASSWORDS = Set.of(
            "123456789012",
            "1234567890ab",
            "admin123456",
            "admin123456!",
            "iloveyou123",
            "letmein12345",
            "password123",
            "password123!",
            "password1234",
            "qwerty12345",
            "qwerty123456",
            "shoptest123",
            "welcome1234",
            "welcome123!");

    private final UserMapper userMapper;
    private final PasswordEncoder passwordEncoder;

    private static final int EXPORT_SECTION_LIMIT = 200;
    private static final int DEACTIVATE_ORDER_SCAN_BATCH = 500;
    private static final int DEACTIVATE_ORDER_SCAN_MAX = 2000;

    @Autowired(required = false)
    private UserAddressMapper userAddressMapper;

    @Autowired(required = false)
    private PetProfileMapper petProfileMapper;

    @Autowired(required = false)
    private OrderRepository orderRepository;

    @Autowired(required = false)
    private OrderItemRepository orderItemRepository;

    @Autowired(required = false)
    private WishlistMapper wishlistMapper;

    @Autowired(required = false)
    private UserCouponMapper userCouponMapper;

    @Autowired(required = false)
    private StockAlertRepository stockAlertRepository;

    @Autowired(required = false)
    private NotificationMapper notificationMapper;

    @Autowired(required = false)
    private SupportSessionMapper supportSessionMapper;

    @Autowired(required = false)
    private LoyaltyAccountRepository loyaltyAccountRepository;

    @Autowired(required = false)
    private LoyaltyLedgerRepository loyaltyLedgerRepository;

    @Autowired(required = false)
    private SavedCartItemRepository savedCartItemRepository;

    @Autowired(required = false)
    private CartItemMapper cartItemMapper;

    @Autowired(required = false)
    private JdbcTemplate jdbcTemplate;

    @Autowired(required = false)
    private ObjectProvider<OrderService> orderServiceProvider;

    @Value("${user.dashboard-count-cache-ms:5000}")
    private long dashboardCountCacheMs = 5000L;

    private volatile long cachedCount = -1L;
    private volatile long cachedCountExpiresAtMs = 0L;

    public User findByUsername(String username) {
        String login = normalizeLookupText(username);
        return login == null ? null : userMapper.findByUsername(login);
    }

    public User findByPhone(String phone) {
        String login = normalizeLookupText(phone);
        return login == null ? null : userMapper.findByPhone(login);
    }

    public User findByUsernameOrPhone(String login) {
        String normalizedLogin = normalizeLookupText(login);
        if (normalizedLogin == null) {
            return null;
        }
        User user = userMapper.findByUsernameOrPhone(normalizedLogin);
        if (user == null && !looksLikeEmail(normalizedLogin)) {
            user = findByCompactedLogin(normalizedLogin);
        }
        return user;
    }

    public User findByUsernameOrPhoneOrEmail(String login) {
        String normalizedLogin = normalizeLookupText(login);
        if (normalizedLogin == null) {
            return null;
        }
        User user = userMapper.findByUsernameOrPhoneOrEmail(normalizedLogin);
        if (user == null && !looksLikeEmail(normalizedLogin)) {
            user = findByCompactedLoginWithEmail(normalizedLogin);
        }
        return user;
    }

    public User findById(Long id) {
        return userMapper.findById(id);
    }

    @Transactional(rollbackFor = Exception.class)
    public User register(User user) {
        return register(user, false);
    }

    @Transactional(rollbackFor = Exception.class)
    public User register(User user, boolean guestEmailVerified) {
        if (user == null) {
            throw new IllegalArgumentException("Registration payload is required");
        }
        if (user.getUsername() == null || user.getUsername().trim().isEmpty()) {
            throw new IllegalArgumentException("Username is required");
        }
        if (user.getEmail() == null || user.getEmail().trim().isEmpty()) {
            throw new IllegalArgumentException("Email is required");
        }
        String normalizedEmail = normalizeRequiredStorageText(user.getEmail(), "Email", 100).toLowerCase();
        assertValidEmail(normalizedEmail, "Email");
        String normalizedUsername = normalizeUsernameText(user.getUsername(), "Username", 50);
        if (looksLikeEmail(normalizedUsername)) {
            normalizedUsername = normalizedUsername.toLowerCase(Locale.ROOT);
        }

        User existingEmail = userMapper.findByUsernameOrPhoneOrEmail(normalizedEmail);
        boolean upgradingGuestAccount = isGuestEmailOwner(existingEmail, normalizedEmail);
        User existingUsername = userMapper.findByUsername(normalizedUsername);
        if (existingUsername != null && !isSameUser(existingUsername, existingEmail)) {
            throw duplicatePublicRegistrationDetails();
        }
        if (existingEmail != null) {
            if (!upgradingGuestAccount) {
                throw duplicatePublicRegistrationDetails();
            }
            if (!guestEmailVerified) {
                throw new IllegalArgumentException("Email verification is required to claim guest checkout history");
            }
        }
        assertStrongPassword(user.getPassword(), "Password");
        String normalizedPhone = normalizeRequiredPhoneText(user.getPhone(), "Phone number", USER_PHONE_MAX_CHARS);
        User existingPhone = userMapper.findByPhone(normalizedPhone);
        if (existingPhone != null && !isSameUser(existingPhone, existingEmail)) {
            throw duplicatePublicRegistrationDetails();
        }
        if (upgradingGuestAccount) {
            String rawPassword = user.getPassword();
            applyRegisteredUserFields(user, normalizedUsername, normalizedEmail, normalizedPhone, rawPassword);
            user.setId(existingEmail.getId());
            userMapper.update(user);
            if (orderRepository != null) {
                int clearedGuestOrders = orderRepository.clearGuestFlagsForUser(existingEmail.getId());
                if (clearedGuestOrders > 0) {
                    OrderService orderService = orderServiceProvider == null ? null : orderServiceProvider.getIfAvailable();
                    if (orderService != null) {
                        orderService.invalidateOrderReadCaches();
                    }
                }
            }
            return userMapper.findById(existingEmail.getId());
        }
        applyRegisteredUserFields(user, normalizedUsername, normalizedEmail, normalizedPhone, user.getPassword());
        LocalDateTime now = LocalDateTime.now();
        user.setCreatedAt(now);
        user.setUpdatedAt(now);
        user.setPasswordChangedAt(now);
        userMapper.insert(user);
        invalidateCountCache();
        if (user.getId() != null) {
            User saved = userMapper.findById(user.getId());
            if (saved != null) {
                return saved;
            }
        }
        User saved = userMapper.findByUsernameOrPhoneOrEmail(normalizedEmail);
        return saved != null ? saved : userMapper.findByUsernameOrPhoneOrEmail(normalizedPhone);
    }

    private IllegalArgumentException duplicatePublicRegistrationDetails() {
        return new IllegalArgumentException(REGISTRATION_ACCOUNT_DETAILS_UNAVAILABLE_MESSAGE);
    }

    @Transactional(rollbackFor = Exception.class)
    public void registerAdmin(User user) {
        assertAdminBootstrapLockAcquired();
        try {
            if (userMapper.countAdminUsers() > 0) {
                throw new IllegalArgumentException("Admin bootstrap is already completed");
            }
            if (user.getUsername() == null || user.getUsername().trim().isEmpty()) {
                throw new IllegalArgumentException("Admin username is required");
            }
            if (user.getEmail() == null || user.getEmail().trim().isEmpty()) {
                throw new IllegalArgumentException("Admin email is required");
            }
            assertStrongPassword(user.getPassword(), "Admin password");
            user.setUsername(normalizeRequiredStorageText(user.getUsername(), "Admin username", 50));
            user.setEmail(normalizeRequiredStorageText(user.getEmail(), "Admin email", 100).toLowerCase());
            assertValidEmail(user.getEmail(), "Admin email");
            if (userMapper.findByUsername(user.getUsername()) != null) {
                throw new IllegalArgumentException("Username already registered");
            }
            User existingEmail = userMapper.findByUsernameOrPhoneOrEmail(user.getEmail());
            if (existingEmail != null) {
                throw new IllegalArgumentException("Email already registered");
            }
            user.setPassword(passwordEncoder.encode(user.getPassword()));
            user.setRole(AdminRoleService.SUPER_ADMIN);
            user.setRoleCode(AdminRoleService.SUPER_ADMIN);
            user.setStatus("ACTIVE");
            user.setCreatedAt(LocalDateTime.now());
            user.setUpdatedAt(LocalDateTime.now());
            user.setPasswordChangedAt(user.getUpdatedAt());
            userMapper.insert(user);
            invalidateCountCache();
        } finally {
            userMapper.releaseAdminBootstrapLock();
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public void update(User user) {
        if (user == null || user.getId() == null) {
            throw new IllegalArgumentException("User is required");
        }
        User current = userMapper.findById(user.getId());
        if (current == null) {
            throw new IllegalArgumentException("User not found");
        }
        normalizeMutableProfileFields(user, current);
        user.setUpdatedAt(LocalDateTime.now());
        userMapper.update(user);
    }

    private void normalizeMutableProfileFields(User user, User current) {
        if (user.getEmail() != null && !Objects.equals(user.getEmail(), current.getEmail())) {
            user.setEmail(normalizeOptionalEmailForUpdate(user.getId(), user.getEmail()));
        }
        if (user.getPhone() != null && !Objects.equals(user.getPhone(), current.getPhone())) {
            user.setPhone(normalizeOptionalPhoneForUpdate(user.getId(), user.getPhone()));
        }
        if (user.getAddress() != null && !Objects.equals(user.getAddress(), current.getAddress())) {
            String normalizedAddress = normalizeOptionalStorageText(user.getAddress(), "Address", 260);
            user.setAddress(normalizedAddress == null ? "" : normalizedAddress);
        }
    }

    private String normalizeOptionalEmailForUpdate(Long userId, String email) {
        String normalizedEmail = normalizeOptionalStorageText(email, "Email", 100);
        if (normalizedEmail == null) {
            return "";
        }
        normalizedEmail = normalizedEmail.toLowerCase(Locale.ROOT);
        assertValidEmail(normalizedEmail, "Email");
        User existingEmail = userMapper.findByUsernameOrPhoneOrEmail(normalizedEmail);
        if (existingEmail != null && !userId.equals(existingEmail.getId())) {
            throw new IllegalArgumentException("Email already registered");
        }
        return normalizedEmail;
    }

    private String normalizeOptionalPhoneForUpdate(Long userId, String phone) {
        String normalizedPhone = normalizeOptionalPhoneText(phone, "Phone number", USER_PHONE_MAX_CHARS);
        if (normalizedPhone == null) {
            return "";
        }
        User existingPhone = userMapper.findByPhone(normalizedPhone);
        if (existingPhone != null && !userId.equals(existingPhone.getId())) {
            throw new IllegalArgumentException("Phone number already registered");
        }
        return normalizedPhone;
    }

    @Transactional(rollbackFor = Exception.class)
    public void updateProfileContact(Long userId, String email, String phone) {
        User current = userMapper.findById(userId);
        if (current == null) {
            throw new IllegalArgumentException("User not found");
        }
        String normalizedEmail = normalizeRequiredStorageText(email, "Email", 100);
        normalizedEmail = normalizedEmail.toLowerCase();
        assertValidEmail(normalizedEmail, "Email");
        String normalizedPhone = normalizeOptionalPhoneText(phone, "Phone number", USER_PHONE_MAX_CHARS);

        if (!normalizedEmail.equalsIgnoreCase(current.getEmail())) {
            User existingEmail = userMapper.findByUsernameOrPhoneOrEmail(normalizedEmail);
            if (existingEmail != null && !userId.equals(existingEmail.getId())) {
                throw new IllegalArgumentException("Email already registered");
            }
        }
        if (normalizedPhone != null && !normalizedPhone.equals(current.getPhone())) {
            User existingPhone = userMapper.findByPhone(normalizedPhone);
            if (existingPhone != null && !userId.equals(existingPhone.getId())) {
                throw new IllegalArgumentException("Phone number already registered");
            }
        }
        userMapper.updateProfileContact(userId, normalizedEmail, normalizedPhone, LocalDateTime.now());
    }

    @Transactional(rollbackFor = Exception.class)
    public void updateRoleAccess(Long userId, String role, String roleCode) {
        userMapper.updateRoleAccess(userId, role, roleCode, LocalDateTime.now());
    }

    @Transactional(rollbackFor = Exception.class)
    public void updatePassword(Long userId, String oldPassword, String newPassword) {
        assertPasswordCandidate(oldPassword, "Current password");
        assertStrongPassword(newPassword, "New password");
        User user = userMapper.findById(userId);
        if (user != null && passwordEncoder.matches(oldPassword, user.getPassword())) {
            userMapper.updatePassword(userId, passwordEncoder.encode(newPassword), LocalDateTime.now());
        } else {
            throw new IllegalArgumentException("Current password is incorrect");
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public void resetPassword(String login, String email, String newPassword) {
        assertStrongPassword(newPassword, "New password");
        String normalizedLogin = normalizeLookupText(login);
        String normalizedEmail = normalizeRequiredStorageText(email, "Email", 100).toLowerCase(Locale.ROOT);
        assertValidEmail(normalizedEmail, "Email");
        User user = normalizedLogin == null ? null : findByUsernameOrPhoneOrEmail(normalizedLogin);
        if (user == null || user.getEmail() == null || !user.getEmail().equalsIgnoreCase(normalizedEmail)) {
            throw new IllegalArgumentException("Account information does not match");
        }
        userMapper.updatePassword(user.getId(), passwordEncoder.encode(newPassword), LocalDateTime.now());
    }

    public long countSearch(String keyword, String role, String status) {
        return userMapper.countSearch(
                searchLikeTerm(keyword),
                normalizeText(role, 40),
                normalizeText(status, 40));
    }

    public List<User> searchPage(String keyword, String role, String status, int page, int size) {
        int safeSize = Math.max(1, Math.min(size, 500));
        int safePage = Math.max(1, page);
        long offsetLong = (long) (safePage - 1) * safeSize;
        int offset = offsetLong > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) offsetLong;
        return userMapper.searchPage(
                searchLikeTerm(keyword),
                normalizeText(role, 40),
                normalizeText(status, 40),
                safeSize,
                offset);
    }

    public UserAdminSummaryResponse adminSummary(String keyword, String role, String status) {
        Map<String, Object> row = userMapper.adminSummary(
                searchLikeTerm(keyword),
                normalizeText(role, 40),
                normalizeText(status, 40));
        UserAdminSummaryResponse response = new UserAdminSummaryResponse();
        response.setTotalUsers(numberValue(row, "totalUsers"));
        response.setActiveUsers(numberValue(row, "activeUsers"));
        response.setBannedUsers(numberValue(row, "bannedUsers"));
        response.setAdminUsers(numberValue(row, "adminUsers"));
        response.setCustomerUsers(numberValue(row, "customerUsers"));
        response.setMissingEmailUsers(numberValue(row, "missingEmailUsers"));
        response.setMissingPhoneUsers(numberValue(row, "missingPhoneUsers"));
        response.setReadyUsers(numberValue(row, "readyUsers"));
        response.setAdminRatioPercent(response.getTotalUsers() == 0
                ? 0
                : (int) Math.round(response.getAdminUsers() * 100.0 / response.getTotalUsers()));
        response.setHealthScore(calculateUserHealthScore(response));
        response.setCheckedAt(Instant.now().toString());
        return response;
    }

    @Transactional(rollbackFor = Exception.class)
    public void deleteById(Long id) {
        userMapper.deleteById(id);
        invalidateCountCache();
    }

    @Transactional(rollbackFor = Exception.class)
    public User anonymizeDeletedUser(Long id) {
        if (id == null) {
            throw new IllegalArgumentException("User is required");
        }
        User current = userMapper.findById(id);
        if (current == null) {
            throw new IllegalArgumentException("User not found");
        }
        LocalDateTime now = LocalDateTime.now();
        User anonymized = new User();
        anonymized.setId(id);
        anonymized.setUsername("deleted_" + id);
        anonymized.setPassword(passwordEncoder.encode(UUID.randomUUID().toString() + "!Aa1" + UUID.randomUUID()));
        anonymized.setPasswordChangedAt(now);
        anonymized.setAddress("");
        anonymized.setRole("USER");
        anonymized.setRoleCode("");
        anonymized.setStatus("DELETED");
        anonymized.setUpdatedAt(now);
        userMapper.update(anonymized);
        userMapper.updateProfileContact(id, null, null, now);
        purgeDeactivatedUserOwnedData(id);
        invalidateCountCache();
        User updated = userMapper.findById(id);
        return updated != null ? updated : anonymized;
    }

    private void purgeDeactivatedUserOwnedData(Long userId) {
        if (stockAlertRepository != null) {
            stockAlertRepository.deleteByUserId(userId);
        }
        if (userAddressMapper != null) {
            userAddressMapper.deleteByUserId(userId);
        }
        if (petProfileMapper != null) {
            petProfileMapper.deleteByUserId(userId);
        }
        if (cartItemMapper != null) {
            cartItemMapper.deleteByUserId(userId);
        }
        if (savedCartItemRepository != null) {
            savedCartItemRepository.deleteByUserId(userId);
        }
        if (wishlistMapper != null) {
            wishlistMapper.deleteByUserId(userId);
        }
    }

    @Override
    public boolean matchesPassword(Long userId, String rawPassword) {
        if (userId == null || rawPassword == null || rawPassword.trim().isEmpty() || rawPassword.length() > PASSWORD_MAX_CHARS) {
            return false;
        }
        User user = userMapper.findById(userId);
        return user != null && user.getPassword() != null && passwordEncoder.matches(rawPassword, user.getPassword());
    }

    @Override
    public Map<String, Object> exportUserData(Long userId) {
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "User is required");
        }
        User user = userMapper.findById(userId);
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found");
        }

        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("exportedAt", Instant.now().toString());
        snapshot.put("profile", buildExportProfile(user));
        snapshot.put("addresses", buildExportAddresses(userId));
        snapshot.put("pets", buildExportPets(userId));
        snapshot.put("orders", buildExportOrders(userId));
        snapshot.put("reviews", buildExportReviews(userId));
        snapshot.put("wishlist", buildExportWishlist(userId));
        snapshot.put("coupons", buildExportCoupons(userId));
        snapshot.put("stockAlerts", buildExportStockAlerts(userId));
        snapshot.put("notifications", buildExportNotifications(userId));
        snapshot.put("supportSessions", buildExportSupportSessions(userId));
        snapshot.put("loyalty", buildExportLoyalty(userId));
        snapshot.put("savedCartItems", buildExportSavedCartItems(userId));
        return snapshot;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> deactivateOwnAccount(Long userId) {
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "User is required");
        }
        User current = userMapper.findByIdForUpdate(userId);
        if (current == null) {
            current = userMapper.findById(userId);
        }
        if (current == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found");
        }
        if ("DELETED".equalsIgnoreCase(current.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Account is already deactivated");
        }
        if (isSuperAdmin(current) && countActiveSuperAdmins() <= 1L) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Cannot deactivate the last SUPER_ADMIN account");
        }

        List<Long> pendingPaymentOrderIds = new ArrayList<>();
        if (orderRepository != null) {
            for (int offset = 0; offset < DEACTIVATE_ORDER_SCAN_MAX; offset += DEACTIVATE_ORDER_SCAN_BATCH) {
                List<Order> batch = orderRepository.findByUserIdPage(userId, offset, DEACTIVATE_ORDER_SCAN_BATCH);
                if (batch == null || batch.isEmpty()) {
                    break;
                }
                for (Order order : batch) {
                    if (order == null || order.getStatus() == null) {
                        continue;
                    }
                    String status = order.getStatus().trim().toUpperCase(Locale.ROOT);
                    if (isInFlightOrderStatus(status)) {
                        throw new ResponseStatusException(
                                HttpStatus.CONFLICT,
                                "Account cannot be deactivated while orders are in progress");
                    }
                    if ("PENDING_PAYMENT".equals(status) && order.getId() != null) {
                        pendingPaymentOrderIds.add(order.getId());
                    }
                }
                if (batch.size() < DEACTIVATE_ORDER_SCAN_BATCH) {
                    break;
                }
            }
        }

        int cancelledPendingOrders = 0;
        OrderService orderService = orderServiceProvider == null ? null : orderServiceProvider.getIfAvailable();
        for (Long pendingOrderId : pendingPaymentOrderIds) {
            if (orderService != null && orderService.cancelOrder(pendingOrderId)) {
                cancelledPendingOrders++;
            }
        }

        anonymizeDeletedUser(userId);
        log.info("User self-deactivated account: userId={}, cancelledPendingOrders={}", userId, cancelledPendingOrders);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("message", "Account deactivated");
        result.put("deactivated", true);
        result.put("cancelledPendingOrders", cancelledPendingOrders);
        return result;
    }

    private boolean isSuperAdmin(User user) {
        if (user == null) {
            return false;
        }
        return AdminRoleService.SUPER_ADMIN.equalsIgnoreCase(user.getRole())
                || AdminRoleService.SUPER_ADMIN.equalsIgnoreCase(user.getRoleCode());
    }

    private long countActiveSuperAdmins() {
        if (jdbcTemplate != null) {
            try {
                Long count = jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM users WHERE UPPER(COALESCE(status, '')) = 'ACTIVE' "
                                + "AND (UPPER(COALESCE(role, '')) = 'SUPER_ADMIN' OR UPPER(COALESCE(role_code, '')) = 'SUPER_ADMIN')",
                        Long.class);
                if (count != null) {
                    return count;
                }
            } catch (RuntimeException ex) {
                log.warn("Failed to count active SUPER_ADMIN users via JdbcTemplate; falling back to admin count", ex);
            }
        }
        return userMapper.countAdminUsers();
    }

    private boolean isInFlightOrderStatus(String status) {
        return "PENDING_SHIPMENT".equals(status)
                || "SHIPPED".equals(status)
                || status.startsWith("RETURN_");
    }

    private Map<String, Object> buildExportProfile(User user) {
        Map<String, Object> profile = new LinkedHashMap<>();
        profile.put("id", user.getId());
        profile.put("username", user.getUsername());
        profile.put("email", user.getEmail());
        profile.put("phone", user.getPhone());
        profile.put("address", user.getAddress());
        profile.put("role", user.getRole());
        profile.put("status", user.getStatus());
        profile.put("createdAt", user.getCreatedAt());
        profile.put("updatedAt", user.getUpdatedAt());
        return profile;
    }

    private List<UserAddressResponse> buildExportAddresses(Long userId) {
        if (userAddressMapper == null) {
            return List.of();
        }
        List<UserAddress> addresses = userAddressMapper.findByUserId(userId, EXPORT_SECTION_LIMIT);
        if (addresses == null || addresses.isEmpty()) {
            return List.of();
        }
        List<UserAddressResponse> responses = new ArrayList<>(addresses.size());
        for (UserAddress address : addresses) {
            if (address != null) {
                responses.add(UserAddressResponse.from(address));
            }
        }
        return responses;
    }

    private List<PetProfile> buildExportPets(Long userId) {
        if (petProfileMapper == null) {
            return List.of();
        }
        List<PetProfile> pets = petProfileMapper.findByUserId(userId, EXPORT_SECTION_LIMIT);
        return pets == null ? List.of() : pets;
    }

    private List<Map<String, Object>> buildExportOrders(Long userId) {
        if (orderRepository == null) {
            return List.of();
        }
        List<Order> orders = orderRepository.findByUserIdPage(userId, 0, EXPORT_SECTION_LIMIT);
        if (orders == null || orders.isEmpty()) {
            return List.of();
        }
        List<Long> orderIds = new ArrayList<>(orders.size());
        for (Order order : orders) {
            if (order != null && order.getId() != null) {
                orderIds.add(order.getId());
            }
        }
        Map<Long, List<OrderItemCustomerResponse>> itemsByOrderId = new LinkedHashMap<>();
        if (orderItemRepository != null && !orderIds.isEmpty()) {
            List<OrderItem> allItems = orderItemRepository.findByOrderIds(orderIds);
            if (allItems != null) {
                for (OrderItem item : allItems) {
                    if (item != null && item.getOrderId() != null) {
                        itemsByOrderId.computeIfAbsent(item.getOrderId(), ignored -> new ArrayList<>())
                                .add(OrderItemCustomerResponse.from(item));
                    }
                }
            }
        }
        List<Map<String, Object>> exportedOrders = new ArrayList<>(orders.size());
        for (Order order : orders) {
            if (order == null) {
                continue;
            }
            OrderCustomerResponse customerOrder = OrderCustomerResponse.from(order);
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("id", customerOrder.getId());
            entry.put("orderNo", customerOrder.getOrderNo());
            entry.put("status", customerOrder.getStatus());
            entry.put("totalAmount", customerOrder.getTotalAmount());
            entry.put("originalAmount", customerOrder.getOriginalAmount());
            entry.put("discountAmount", customerOrder.getDiscountAmount());
            entry.put("shippingFee", customerOrder.getShippingFee());
            entry.put("refundedAmount", customerOrder.getRefundedAmount());
            entry.put("couponName", customerOrder.getCouponName());
            entry.put("paymentMethod", customerOrder.getPaymentMethod());
            entry.put("shippingAddress", customerOrder.getShippingAddress());
            entry.put("recipientName", customerOrder.getRecipientName());
            entry.put("recipientPhone", customerOrder.getRecipientPhone());
            entry.put("contactEmail", customerOrder.getContactEmail());
            entry.put("customerNote", customerOrder.getCustomerNote());
            entry.put("trackingNumber", customerOrder.getTrackingNumber());
            entry.put("trackingCarrierCode", customerOrder.getTrackingCarrierCode());
            entry.put("trackingCarrierName", customerOrder.getTrackingCarrierName());
            entry.put("returnReason", customerOrder.getReturnReason());
            entry.put("returnRejectionReason", customerOrder.getReturnRejectionReason());
            entry.put("returnTrackingNumber", customerOrder.getReturnTrackingNumber());
            entry.put("invoiceRequested", customerOrder.getInvoiceRequested());
            entry.put("taxRfc", customerOrder.getTaxRfc());
            entry.put("taxLegalName", customerOrder.getTaxLegalName());
            entry.put("taxCfdiUse", customerOrder.getTaxCfdiUse());
            entry.put("taxPostalCode", customerOrder.getTaxPostalCode());
            entry.put("taxRegime", customerOrder.getTaxRegime());
            entry.put("shippedAt", customerOrder.getShippedAt());
            entry.put("completedAt", customerOrder.getCompletedAt());
            entry.put("refundedAt", customerOrder.getRefundedAt());
            entry.put("createdAt", customerOrder.getCreatedAt());
            entry.put("items", itemsByOrderId.getOrDefault(order.getId(), List.of()));
            exportedOrders.add(entry);
        }
        return exportedOrders;
    }

    private List<Map<String, Object>> buildExportReviews(Long userId) {
        if (jdbcTemplate == null) {
            return List.of();
        }
        try {
            List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                    "SELECT id, product_id, order_id, rating, comment, image_urls, status, "
                            + "admin_reply, replied_at, helpful_count, created_at, updated_at "
                            + "FROM reviews WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
                    userId, EXPORT_SECTION_LIMIT);
            List<Map<String, Object>> reviews = new ArrayList<>(rows.size());
            for (Map<String, Object> row : rows) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", row.get("id"));
                item.put("productId", row.get("product_id"));
                item.put("orderId", row.get("order_id"));
                item.put("rating", row.get("rating"));
                item.put("comment", row.get("comment"));
                Object imageUrls = row.get("image_urls");
                item.put("imageUrls", ReviewImageUrlCodec.parse(imageUrls == null ? null : String.valueOf(imageUrls)));
                item.put("status", row.get("status"));
                item.put("adminReply", row.get("admin_reply"));
                item.put("repliedAt", row.get("replied_at"));
                item.put("helpfulCount", row.get("helpful_count"));
                item.put("createdAt", row.get("created_at"));
                item.put("updatedAt", row.get("updated_at"));
                reviews.add(item);
            }
            return reviews;
        } catch (RuntimeException ex) {
            log.warn("Failed to load user reviews for data export: userId={}", userId, ex);
            return List.of();
        }
    }

    private List<Wishlist> buildExportWishlist(Long userId) {
        if (wishlistMapper == null) {
            return List.of();
        }
        List<Wishlist> items = wishlistMapper.findByUserId(userId, EXPORT_SECTION_LIMIT);
        return items == null ? List.of() : items;
    }

    private List<UserCouponResponse> buildExportCoupons(Long userId) {
        if (userCouponMapper == null) {
            return List.of();
        }
        List<UserCoupon> coupons = userCouponMapper.findByUserIdLimited(userId, EXPORT_SECTION_LIMIT);
        if (coupons == null || coupons.isEmpty()) {
            return List.of();
        }
        List<UserCouponResponse> responses = new ArrayList<>(coupons.size());
        for (UserCoupon coupon : coupons) {
            if (coupon != null) {
                responses.add(UserCouponResponse.from(coupon));
            }
        }
        return responses;
    }

    private List<Map<String, Object>> buildExportStockAlerts(Long userId) {
        if (stockAlertRepository == null) {
            return List.of();
        }
        List<StockAlert> alerts = stockAlertRepository.findByUserIdOrderByCreatedAtDesc(userId);
        if (alerts == null || alerts.isEmpty()) {
            return List.of();
        }
        int limit = Math.min(alerts.size(), EXPORT_SECTION_LIMIT);
        List<Map<String, Object>> exported = new ArrayList<>(limit);
        for (int index = 0; index < limit; index++) {
            StockAlert alert = alerts.get(index);
            if (alert == null) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", alert.getId());
            item.put("productId", alert.getProductId());
            item.put("email", alert.getEmail());
            item.put("status", alert.getStatus());
            item.put("createdAt", alert.getCreatedAt());
            item.put("notifiedAt", alert.getNotifiedAt());
            exported.add(item);
        }
        return exported;
    }

    private List<Notification> buildExportNotifications(Long userId) {
        if (notificationMapper == null) {
            return List.of();
        }
        List<Notification> notifications = notificationMapper.findByUserIdPage(userId, EXPORT_SECTION_LIMIT, 0);
        return notifications == null ? List.of() : notifications;
    }

    private List<SupportSessionCustomerResponse> buildExportSupportSessions(Long userId) {
        if (supportSessionMapper == null) {
            return List.of();
        }
        List<SupportSession> sessions = supportSessionMapper.findByUserId(userId, EXPORT_SECTION_LIMIT);
        if (sessions == null || sessions.isEmpty()) {
            return List.of();
        }
        List<SupportSessionCustomerResponse> summaries = new ArrayList<>(sessions.size());
        for (SupportSession session : sessions) {
            if (session != null) {
                summaries.add(SupportSessionCustomerResponse.from(session));
            }
        }
        return summaries;
    }

    private Map<String, Object> buildExportLoyalty(Long userId) {
        Map<String, Object> loyalty = new LinkedHashMap<>();
        Map<String, Object> accountData = new LinkedHashMap<>();
        LoyaltyAccount account = loyaltyAccountRepository == null
                ? null
                : loyaltyAccountRepository.findById(userId).orElse(null);
        accountData.put("pointsBalance", account == null || account.getPointsBalance() == null ? 0 : account.getPointsBalance());
        accountData.put("lifetimePoints", account == null || account.getLifetimePoints() == null ? 0 : account.getLifetimePoints());
        accountData.put("lifetimeSpend", account == null || account.getLifetimeSpend() == null
                ? java.math.BigDecimal.ZERO.setScale(2, java.math.RoundingMode.HALF_UP)
                : account.getLifetimeSpend());
        accountData.put("tier", account == null || account.getTier() == null ? "BRONZE" : account.getTier());
        accountData.put("updatedAt", account == null ? null : account.getUpdatedAt());
        loyalty.put("account", accountData);

        List<Map<String, Object>> ledgerItems = new ArrayList<>();
        if (loyaltyLedgerRepository != null) {
            Page<LoyaltyLedger> page = loyaltyLedgerRepository.findByUserIdOrderByCreatedAtDescIdDesc(
                    userId, PageRequest.of(0, EXPORT_SECTION_LIMIT));
            if (page != null && page.hasContent()) {
                for (LoyaltyLedger row : page.getContent()) {
                    if (row == null) {
                        continue;
                    }
                    Map<String, Object> entry = new LinkedHashMap<>();
                    entry.put("id", row.getId());
                    entry.put("deltaPoints", row.getDeltaPoints());
                    entry.put("balanceAfter", row.getBalanceAfter());
                    entry.put("eventType", row.getEventType());
                    entry.put("referenceType", row.getReferenceType());
                    entry.put("referenceId", row.getReferenceId());
                    entry.put("referenceKey", row.getReferenceKey());
                    entry.put("spendDelta", row.getSpendDelta());
                    entry.put("description", row.getDescription());
                    entry.put("createdAt", row.getCreatedAt());
                    ledgerItems.add(entry);
                }
            }
        }
        loyalty.put("ledger", ledgerItems);
        return loyalty;
    }

    private List<Map<String, Object>> buildExportSavedCartItems(Long userId) {
        if (savedCartItemRepository == null) {
            return List.of();
        }
        List<SavedCartItem> items = savedCartItemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(userId);
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        int limit = Math.min(items.size(), EXPORT_SECTION_LIMIT);
        List<Map<String, Object>> exported = new ArrayList<>(limit);
        for (int index = 0; index < limit; index++) {
            SavedCartItem item = items.get(index);
            if (item == null) {
                continue;
            }
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("id", item.getId());
            entry.put("productId", item.getProductId());
            entry.put("quantity", item.getQuantity());
            entry.put("selectedSpecs", item.getSelectedSpecs());
            entry.put("createdAt", item.getCreatedAt());
            entry.put("updatedAt", item.getUpdatedAt());
            exported.add(entry);
        }
        return exported;
    }

    public long count() {
        long ttlMs = Math.max(0L, dashboardCountCacheMs);
        if (ttlMs == 0L) {
            return userMapper.countAll();
        }
        long now = System.currentTimeMillis();
        long currentCount = cachedCount;
        if (currentCount >= 0L && now < cachedCountExpiresAtMs) {
            return currentCount;
        }
        synchronized (this) {
            now = System.currentTimeMillis();
            if (cachedCount >= 0L && now < cachedCountExpiresAtMs) {
                return cachedCount;
            }
            long freshCount = userMapper.countAll();
            cachedCount = freshCount;
            cachedCountExpiresAtMs = now + ttlMs;
            return freshCount;
        }
    }

    private void invalidateCountCache() {
        cachedCount = -1L;
        cachedCountExpiresAtMs = 0L;
    }

    private int calculateUserHealthScore(UserAdminSummaryResponse summary) {
        int adminRisk = summary.getAdminRatioPercent() > 25 && summary.getTotalUsers() >= 4 ? 18 : 0;
        long rawScore = 100
                - summary.getBannedUsers() * 8
                - summary.getMissingEmailUsers() * 10
                - summary.getMissingPhoneUsers() * 4
                - adminRisk;
        return (int) Math.max(0, Math.min(100, rawScore));
    }

    private long numberValue(Map<String, Object> row, String key) {
        if (row == null || row.isEmpty()) {
            return 0;
        }
        Object value = row.get(key);
        if (value == null) {
            value = row.get(camelToSnake(key));
        }
        if (value == null) {
            value = row.get(key.toLowerCase());
        }
        if (value == null) {
            value = row.get(key.toUpperCase());
        }
        if (value == null) {
            String snake = camelToSnake(key);
            value = row.get(snake.toLowerCase());
            if (value == null) {
                value = row.get(snake.toUpperCase());
            }
        }
        return value instanceof Number ? ((Number) value).longValue() : 0;
    }

    private String camelToSnake(String value) {
        return value.replaceAll("([a-z])([A-Z])", "$1_$2").toLowerCase();
    }

    private void assertAdminBootstrapLockAcquired() {
        Long acquired = userMapper.acquireAdminBootstrapLock();
        if (acquired == null || acquired.longValue() != 1L) {
            throw new IllegalStateException("Admin bootstrap is currently locked");
        }
    }

    private void applyRegisteredUserFields(User user, String username, String email, String phone, String rawPassword) {
        LocalDateTime now = LocalDateTime.now();
        user.setUsername(username);
        user.setEmail(email);
        user.setPhone(phone);
        user.setPassword(passwordEncoder.encode(rawPassword));
        user.setRole("USER");
        user.setStatus("ACTIVE");
        user.setUpdatedAt(now);
        user.setPasswordChangedAt(now);
    }

    private void assertStrongPassword(String password, String fieldName) {
        String normalizedFieldName = fieldName == null || fieldName.isBlank() ? "Password" : fieldName;
        if (password == null || password.trim().isEmpty()) {
            throw new IllegalArgumentException(normalizedFieldName + " is required");
        }
        if (password.length() < PASSWORD_MIN_CHARS || password.length() > PASSWORD_MAX_CHARS) {
            throw new IllegalArgumentException(normalizedFieldName + " must be 12 to 128 characters");
        }
        if (COMMON_PASSWORDS.contains(password.trim().toLowerCase(Locale.ROOT))) {
            throw new IllegalArgumentException(normalizedFieldName + " is too common");
        }
        if (passwordCharacterClassCount(password) < 3) {
            throw new IllegalArgumentException(normalizedFieldName
                    + " must include at least three of: lowercase letters, uppercase letters, numbers, and symbols");
        }
    }

    private int passwordCharacterClassCount(String password) {
        int classes = 0;
        if (password.codePoints().anyMatch(Character::isLowerCase)) {
            classes++;
        }
        if (password.codePoints().anyMatch(Character::isUpperCase)) {
            classes++;
        }
        if (password.codePoints().anyMatch(Character::isDigit)) {
            classes++;
        }
        if (password.codePoints().anyMatch(codePoint ->
                !Character.isLetterOrDigit(codePoint) && !Character.isWhitespace(codePoint))) {
            classes++;
        }
        return classes;
    }

    private void assertPasswordCandidate(String password, String fieldName) {
        String normalizedFieldName = fieldName == null || fieldName.isBlank() ? "Password" : fieldName;
        if (password == null || password.trim().isEmpty()) {
            throw new IllegalArgumentException(normalizedFieldName + " is required");
        }
        if (password.length() > PASSWORD_MAX_CHARS) {
            throw new IllegalArgumentException(normalizedFieldName + " is too long");
        }
    }

    private boolean isGuestEmailOwner(User user, String normalizedEmail) {
        return user != null
                && user.getId() != null
                && user.getEmail() != null
                && user.getEmail().equalsIgnoreCase(normalizedEmail)
                && "GUEST".equalsIgnoreCase(user.getStatus());
    }

    public boolean isGuestEmailOwner(String email) {
        String normalizedEmail = normalizeLookupText(email);
        if (normalizedEmail == null || !looksLikeEmail(normalizedEmail)) {
            return false;
        }
        User existingEmail = userMapper.findByUsernameOrPhoneOrEmail(normalizedEmail);
        return isGuestEmailOwner(existingEmail, normalizedEmail);
    }

    private boolean isSameUser(User left, User right) {
        return left != null
                && right != null
                && left.getId() != null
                && left.getId().equals(right.getId());
    }

    private String normalizeText(String value, int maxLength) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        String normalized = value.replaceAll("\\p{Cntrl}", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (normalized.isEmpty()) {
            return null;
        }
        return normalized.length() <= maxLength ? normalized : normalized.substring(0, maxLength);
    }

    private String searchLikeTerm(String value) {
        String normalized = normalizeText(value, 120);
        return normalized == null ? null : escapeLikeLiteral(normalized);
    }

    private String escapeLikeLiteral(String value) {
        return value.replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
    }

    private String normalizeRequiredStorageText(String value, String field, int maxLength) {
        String normalized = normalizeStorageText(value, field, maxLength);
        if (normalized == null) {
            throw new IllegalArgumentException(field + " is required");
        }
        return normalized;
    }

    private String normalizeOptionalStorageText(String value, String field, int maxLength) {
        return normalizeStorageText(value, field, maxLength);
    }

    private String normalizeRequiredPhoneText(String value, String field, int maxLength) {
        String normalized = normalizePhoneText(value, field, maxLength);
        if (normalized == null) {
            throw new IllegalArgumentException(field + " is required");
        }
        return normalized;
    }

    private String normalizeOptionalPhoneText(String value, String field, int maxLength) {
        return normalizePhoneText(value, field, maxLength);
    }

    private String normalizePhoneText(String value, String field, int maxLength) {
        String normalized = normalizeStorageText(value, field, Math.max(maxLength * 2, maxLength));
        if (normalized == null) {
            return null;
        }
        if (normalized.startsWith("+")) {
            normalized = "+" + normalized.substring(1).replaceAll("\\D+", "");
        } else {
            normalized = normalized.replaceAll("\\D+", "");
        }
        if (normalized.isEmpty()) {
            return null;
        }
        if (normalized.length() > maxLength) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return normalized;
    }

    private String normalizeStorageText(String value, String field, int maxLength) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        String normalized = value.replaceAll("\\p{Cntrl}", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (normalized.isEmpty()) {
            return null;
        }
        if (normalized.length() > maxLength) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return normalized;
    }

    private String normalizeLookupText(String value) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        String normalized = value.replaceAll("\\p{Cntrl}", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (normalized.isEmpty()) {
            return null;
        }
        return normalized.contains("@") ? normalized.toLowerCase(Locale.ROOT) : normalized;
    }

    private User findByCompactedLogin(String normalizedLogin) {
        for (String candidate : compactLoginCandidates(normalizedLogin)) {
            User user = userMapper.findByUsernameOrPhone(candidate);
            if (user != null) {
                return user;
            }
        }
        return null;
    }

    private User findByCompactedLoginWithEmail(String normalizedLogin) {
        for (String candidate : compactLoginCandidates(normalizedLogin)) {
            User user = userMapper.findByUsernameOrPhoneOrEmail(candidate);
            if (user != null) {
                return user;
            }
        }
        return null;
    }

    private List<String> compactLoginCandidates(String normalizedLogin) {
        String compactWhitespace = normalizedLogin.replaceAll("\\s+", "");
        String compactPhone = compactWhitespace.startsWith("+")
                ? "+" + compactWhitespace.substring(1).replaceAll("\\D+", "")
                : compactWhitespace.replaceAll("\\D+", "");
        if (compactPhone.startsWith("+")) {
            compactPhone = "+" + compactPhone.substring(1).replace("+", "");
        } else {
            compactPhone = compactPhone.replace("+", "");
        }
        compactPhone = compactPhone.equals("+") ? "" : compactPhone;
        List<String> candidates = new ArrayList<>();
        addCompactLoginCandidate(candidates, compactWhitespace, normalizedLogin);
        addCompactLoginCandidate(candidates, compactPhone, normalizedLogin);
        return candidates;
    }

    private void addCompactLoginCandidate(List<String> candidates, String candidate, String original) {
        if (candidate == null || candidate.isBlank() || candidate.equals(original) || candidates.contains(candidate)) {
            return;
        }
        candidates.add(candidate);
    }

    private String normalizeUsernameText(String value, String field, int maxLength) {
        String normalized = normalizeRequiredStorageText(value, field, maxLength);
        if (!looksLikeEmail(normalized)) {
            normalized = normalized.replaceAll("\\s+", "");
        }
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException(field + " is required");
        }
        if (normalized.length() > maxLength) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return normalized;
    }

    private void assertValidEmail(String value, String field) {
        if (value == null || !EMAIL_PATTERN.matcher(value).matches()) {
            throw new IllegalArgumentException(field + " format is invalid");
        }
    }

    private boolean looksLikeEmail(String value) {
        return value != null && value.indexOf('@') > 0;
    }
}
