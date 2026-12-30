from app.domain.shop_settings import ShopSettings

DEMO_OWNER_ID = "demo"
DEMO_SHOP = ShopSettings(
    shop_name="Demo shop",
    shop_address="1 Example Lane, Singapore 000001",
    gst_registered=True,
    gst_reg_no="M0-0000000-0",
    gst_rate_bp=900,
    max_discount_percent=20,
)
