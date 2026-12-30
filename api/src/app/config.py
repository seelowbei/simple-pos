from typing import Annotated, Any, Literal, Self

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    SecretStr,
    field_validator,
    model_validator,
)

from app.domain.paynow_qr import PayNowType

Environment = Literal["local", "staging", "production"]

STRIPE_API_URL = "https://api.stripe.com"
STRIPE_TEST_KEY_PREFIXES = ("sk_test_", "rk_test_")


def split_addresses(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    return {address.strip().lower() for address in value.split(",") if address.strip()}


class Settings(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    environment: Environment
    app_origin: str
    sender_address: str | None = None
    welcome_sender_address: str | None = None

    google_client_id: SecretStr | None = None
    google_client_secret: SecretStr | None = None
    stripe_secret_key: SecretStr | None = None
    stripe_webhook_secret: SecretStr | None = None
    stripe_api_url: str = STRIPE_API_URL
    mailpit_url: str | None = None
    mailjet_api_key: SecretStr | None = None
    mailjet_secret_key: SecretStr | None = None
    ip_hash_key: SecretStr | None = None
    demo_paynow_type: PayNowType | None = Field(default=None, repr=False)
    demo_paynow_value: SecretStr | None = None
    demo_stripe_account_id: SecretStr | None = None
    email_allowlist: Annotated[frozenset[str], BeforeValidator(split_addresses)] = Field(
        default=frozenset(), repr=False
    )

    @field_validator("stripe_secret_key")
    @classmethod
    def refuse_live_stripe_keys(cls, key: SecretStr | None) -> SecretStr | None:
        if key and not key.get_secret_value().startswith(STRIPE_TEST_KEY_PREFIXES):
            raise ValueError("must be a Stripe test key")
        return key

    @model_validator(mode="after")
    def drop_unused_email_settings(self) -> Self:
        if self.environment == "local":
            self.mailjet_api_key = None
            self.mailjet_secret_key = None
        else:
            self.mailpit_url = None
        if self.environment != "staging":
            self.email_allowlist = frozenset()
        return self

    @model_validator(mode="after")
    def use_real_stripe_unless_local(self) -> Self:
        if self.environment != "local":
            self.stripe_api_url = STRIPE_API_URL
        return self

    @classmethod
    def from_env(cls, env: Any) -> Self:
        values = {name: getattr(env, name.upper(), None) for name in cls.model_fields}
        return cls.model_validate(
            {name: value.strip() for name, value in values.items() if value and value.strip()}
        )
