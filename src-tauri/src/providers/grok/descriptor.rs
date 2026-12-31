use crate::providers::ProviderDescriptor;
use crate::usage::models::ProviderId;

pub fn descriptor() -> ProviderDescriptor {
    ProviderDescriptor {
        id: ProviderId::Grok,
        display_name: "Grok",
        brand_color: "#8799aa",
    }
}
