use crate::usage::models::*;
mod cookie_fetcher;
mod descriptor;

use crate::providers::auth::{AuthKind, AuthState};
use crate::providers::{FetchContext, ProviderDescriptor, UsageProvider};
use async_trait::async_trait;
use chrono::Utc;

pub struct GrokProvider {
    descriptor: ProviderDescriptor,
}

impl GrokProvider {
    pub fn new() -> Self {
        Self {
            descriptor: descriptor::descriptor(),
        }
    }
}

#[async_trait]
impl UsageProvider for GrokProvider {
    fn id(&self) -> ProviderId {
        ProviderId::Grok
    }

    fn descriptor(&self) -> &ProviderDescriptor {
        &self.descriptor
    }

    async fn fetch_usage(&self, ctx: &FetchContext) -> Result<UsageSnapshot, String> {
        let cookie = ctx.api_key_for(self.id()).ok_or("Grok unauthenticated")?;
        let window = cookie_fetcher::fetch(cookie).await?;
        Ok(UsageSnapshot {
            provider: self.id(),
            windows: vec![window],
            credits: None,
            plan: None,
            fetched_at: Utc::now(),
            source: DataSource::Cookie,
            provenance: DataProvenance::Internal,
            stale: false,
        })
    }
    async fn fetch_cost_history(&self, _: u32) -> Result<Vec<CostEntry>, String> {
        Ok(vec![])
    }
    async fn check_status(&self) -> ProviderStatus {
        ProviderStatus {
            provider: self.id(),
            health: ProviderHealth::Waiting,
            message: "等待 Grok 额度检测".into(),
            checked_at: Utc::now(),
        }
    }
    fn compute_auth_state(&self, ctx: &FetchContext) -> AuthState {
        let mut state = AuthState::none(self.id());
        if ctx.api_key_for(self.id()).is_some() {
            state.kind = AuthKind::Cookie;
            state.source_path = "grok.com".into();
        }
        state
    }
}
