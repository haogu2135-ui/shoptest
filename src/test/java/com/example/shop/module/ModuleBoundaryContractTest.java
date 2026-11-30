package com.example.shop.module;

import com.example.shop.controller.CouponController;
import com.example.shop.controller.OrderController;
import com.example.shop.controller.PaymentController;
import com.example.shop.controller.SupportController;
import com.example.shop.module.order.OrderModule;
import com.example.shop.module.order.CheckoutModule;
import com.example.shop.module.catalog.CategoryModule;
import com.example.shop.module.catalog.BrandModule;
import com.example.shop.module.catalog.ProductQuestionModule;
import com.example.shop.controller.CategoryController;
import com.example.shop.controller.BrandController;
import com.example.shop.controller.ProductQuestionController;
import com.example.shop.service.CategoryService;
import com.example.shop.service.BrandService;
import com.example.shop.service.ProductQuestionService;
import com.example.shop.controller.CartController;
import com.example.shop.module.cart.CartModule;
import com.example.shop.service.CartService;
import com.example.shop.controller.WishlistController;
import com.example.shop.module.wishlist.WishlistModule;
import com.example.shop.service.WishlistService;
import com.example.shop.controller.NotificationController;
import com.example.shop.module.notification.NotificationModule;
import com.example.shop.service.NotificationService;
import com.example.shop.module.coupon.CouponModule;
import com.example.shop.service.CouponService;
import com.example.shop.controller.CouponController;
import com.example.shop.module.review.ReviewModule;
import com.example.shop.service.ReviewService;
import com.example.shop.controller.ReviewController;
import com.example.shop.controller.ProductReviewAliasController;
import com.example.shop.controller.LogisticsController;
import com.example.shop.module.logistics.LogisticsModule;
import com.example.shop.service.LogisticsService;
import com.example.shop.controller.UserController;
import com.example.shop.module.user.UserModule;
import com.example.shop.module.user.PetProfileModule;
import com.example.shop.module.gallery.PetGalleryModule;
import com.example.shop.module.commerce.SeckillModule;
import com.example.shop.service.UserService;
import com.example.shop.service.PetProfileService;
import com.example.shop.service.PetGalleryService;
import com.example.shop.service.SeckillService;
import com.example.shop.controller.UserAddressController;
import com.example.shop.controller.PetProfileController;
import com.example.shop.controller.PetGalleryController;
import com.example.shop.controller.SeckillController;
import com.example.shop.controller.UserAliasController;
import com.example.shop.controller.UserAddressAliasController;
import com.example.shop.controller.FavoritesController;
import com.example.shop.module.user.AddressModule;
import com.example.shop.service.UserAddressService;
import com.example.shop.controller.SupportController;
import com.example.shop.module.support.SupportModule;
import com.example.shop.service.SupportService;
import com.example.shop.service.OrderService;
import com.example.shop.service.PaymentService;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ModuleBoundaryContractTest {
    private static final List<Class<?>> ORDER_FACING_CONTROLLERS = List.of(
            OrderController.class,
            PaymentController.class,
            SupportController.class);

    @Test
    void orderServiceProvidesTheStorefrontOrderModuleContract() {
        assertTrue(OrderModule.class.isAssignableFrom(OrderService.class));

        for (Class<?> controllerType : ORDER_FACING_CONTROLLERS) {
            Field orderDependency = findField(controllerType, "orderService");
            assertEquals(OrderModule.class, orderDependency.getType(),
                    () -> controllerType.getSimpleName() + " must depend on OrderModule");
        }
    }

    @Test
    void paymentImplementationConsumesTheOrderContract() {
        Field orderDependency = findField(PaymentService.class, "orderService");
        assertEquals(OrderModule.class, orderDependency.getType());
    }

    @Test
    void couponControllerUsesTheNarrowCheckoutContract() {
        Field checkoutDependency = findField(CouponController.class, "orderService");
        assertEquals(CheckoutModule.class, checkoutDependency.getType());
        assertTrue(CheckoutModule.class.isAssignableFrom(OrderService.class));
    }

    @Test
    void categoryControllerUsesTheCatalogCategoryContract() {
        Field categoryDependency = findField(CategoryController.class, "categoryService");
        assertEquals(CategoryModule.class, categoryDependency.getType());
        assertTrue(CategoryModule.class.isAssignableFrom(CategoryService.class));
    }

    @Test
    void brandControllerUsesTheCatalogBrandContract() throws Exception {
        Field brandDependency = findField(BrandController.class, "brandService");
        assertEquals(BrandModule.class, brandDependency.getType());
        assertTrue(BrandModule.class.isAssignableFrom(BrandService.class));
    }

    @Test
    void productQuestionControllerUsesTheCatalogQuestionContract() throws Exception {
        Field questionDependency = ProductQuestionController.class.getDeclaredField("questionService");
        assertEquals(ProductQuestionModule.class, questionDependency.getType());
        assertTrue(ProductQuestionModule.class.isAssignableFrom(ProductQuestionService.class));
    }

    @Test
    void cartControllerUsesTheCartModuleContract() {
        Field cartDependency = findField(CartController.class, "cartService");
        assertEquals(CartModule.class, cartDependency.getType());
        assertTrue(CartModule.class.isAssignableFrom(CartService.class));
    }

    @Test
    void wishlistControllerUsesTheWishlistModuleContract() {
        Field wishlistDependency = findField(WishlistController.class, "wishlistService");
        assertEquals(WishlistModule.class, wishlistDependency.getType());
        assertTrue(WishlistModule.class.isAssignableFrom(WishlistService.class));
    }

    @Test
    void notificationControllerUsesTheNotificationModuleContract() {
        Field notificationDependency = findField(NotificationController.class, "notificationService");
        assertEquals(NotificationModule.class, notificationDependency.getType());
        assertTrue(NotificationModule.class.isAssignableFrom(NotificationService.class));
    }

    @Test
    void couponControllerUsesTheCouponModuleContract() {
        Field couponDependency = findField(CouponController.class, "couponService");
        assertEquals(CouponModule.class, couponDependency.getType());
        assertTrue(CouponModule.class.isAssignableFrom(CouponService.class));
    }

    @Test
    void reviewControllerUsesTheReviewModuleContract() throws Exception {
        Field reviewDependency = ReviewController.class.getDeclaredField("reviewService");
        assertEquals(ReviewModule.class, reviewDependency.getType());
        assertTrue(ReviewModule.class.isAssignableFrom(ReviewService.class));
    }

    @Test
    void reviewAliasControllerUsesTheReviewModuleContract() throws Exception {
        Field reviewDependency = ProductReviewAliasController.class.getDeclaredField("reviewService");
        assertEquals(ReviewModule.class, reviewDependency.getType());
        assertTrue(ReviewModule.class.isAssignableFrom(ReviewService.class));
    }

    @Test
    void logisticsControllerUsesTheLogisticsModuleContract() throws Exception {
        Field logisticsDependency = LogisticsController.class.getDeclaredField("logisticsService");
        assertEquals(LogisticsModule.class, logisticsDependency.getType());
        assertTrue(LogisticsModule.class.isAssignableFrom(LogisticsService.class));
    }

    @Test
    void userControllerUsesTheUserModuleContract() throws Exception {
        Field userDependency = UserController.class.getDeclaredField("userService");
        assertEquals(UserModule.class, userDependency.getType());
        assertTrue(UserModule.class.isAssignableFrom(UserService.class));
    }

    @Test
    void addressControllerUsesTheAddressModuleContract() throws Exception {
        Field addressDependency = UserAddressController.class.getDeclaredField("userAddressService");
        assertEquals(AddressModule.class, addressDependency.getType());
        assertTrue(AddressModule.class.isAssignableFrom(UserAddressService.class));
    }

    @Test
    void storefrontAliasesUseNarrowUserAndWishlistContracts() throws Exception {
        assertEquals(UserModule.class, UserAliasController.class.getDeclaredField("userService").getType());
        assertEquals(AddressModule.class, UserAddressAliasController.class.getDeclaredField("userAddressService").getType());
        assertEquals(WishlistModule.class, FavoritesController.class.getDeclaredField("wishlistService").getType());
    }

    @Test
    void authenticationControllersUseTheUserModuleContract() throws Exception {
        assertEquals(UserModule.class, Class.forName("com.example.shop.controller.AuthController")
                .getDeclaredField("userService").getType());
        assertEquals(UserModule.class, Class.forName("com.example.shop.controller.LoginController")
                .getDeclaredField("userService").getType());
    }

    @Test
    void petProfileControllerUsesThePetProfileModuleContract() throws Exception {
        Field profileDependency = PetProfileController.class.getDeclaredField("petProfileService");
        assertEquals(PetProfileModule.class, profileDependency.getType());
        assertTrue(PetProfileModule.class.isAssignableFrom(PetProfileService.class));
    }

    @Test
    void petGalleryControllerUsesThePetGalleryModuleContract() throws Exception {
        Field galleryDependency = PetGalleryController.class.getDeclaredField("petGalleryService");
        assertEquals(PetGalleryModule.class, galleryDependency.getType());
        assertTrue(PetGalleryModule.class.isAssignableFrom(PetGalleryService.class));
    }

    @Test
    void seckillControllerUsesTheCommerceModuleContract() throws Exception {
        Field seckillDependency = SeckillController.class.getDeclaredField("seckillService");
        assertEquals(SeckillModule.class, seckillDependency.getType());
        assertTrue(SeckillModule.class.isAssignableFrom(SeckillService.class));
    }

    @Test
    void supportControllerUsesTheSupportModuleContract() throws Exception {
        Field supportDependency = SupportController.class.getDeclaredField("supportService");
        assertEquals(SupportModule.class, supportDependency.getType());
        assertTrue(SupportModule.class.isAssignableFrom(SupportService.class));
    }

    @Test
    void storefrontControllersDoNotReintroduceConcreteOrderServiceCoupling() throws Exception {
        for (Class<?> controllerType : ORDER_FACING_CONTROLLERS) {
            Path sourcePath = Path.of("src/main/java/com/example/shop/controller/"
                    + controllerType.getSimpleName() + ".java");
            String source = Files.readString(sourcePath);
            assertFalse(source.contains("import com.example.shop.service.OrderService;"),
                    () -> controllerType.getSimpleName() + " imports the concrete OrderService");
        }
    }

    private Field findField(Class<?> type, String name) {
        try {
            return type.getDeclaredField(name);
        } catch (NoSuchFieldException ex) {
            throw new AssertionError("Missing field " + name + " on " + type.getName(), ex);
        }
    }
}
