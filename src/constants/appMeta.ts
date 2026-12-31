import { version } from "../../package.json";
// Centralized app metadata used by the UI. Manifest files still carry their own
// version fields, but keeping the frontend values here avoids version strings
// drifting across multiple React components.
export const APP_NAME = 'OpenToken Monitor';
export const APP_VERSION = version;
export const APP_REPO_URL = 'https://github.com/bannyhu12138/ai-usage-monitor';
