import { readFileSync } from 'node:fs';

const identityUiInlineStyles = names => names.flatMap(name => (
  readFileSync(`src/modules/identity/ui/${name}.tsx`, 'utf8').match(/\bstyle\s*=/g) || []
));
const profileInlineStyles = identityUiInlineStyles([
  'AccountDashboard', 'AccountHero', 'AccountPlanSection', 'AccountAccessOptions', 'AccountSectionHead',
  'AccountLinks', 'AccountContests', 'AccountSettings',
]);

console.log(`[architecture] authenticated profile inline styles: ${profileInlineStyles.length} / 0`);
if (profileInlineStyles.length > 0) {
  console.error('[architecture] authenticated profile presentation must remain owned by semantic CSS classes');
  process.exit(1);
}

const loginPanelSource = readFileSync('src/modules/identity/ui/LoginPanel.tsx', 'utf8');
const loginCardUse = loginPanelSource.indexOf('<LoginCard');
if (loginCardUse < 0) {
  console.error('[architecture] the signed-out LoginCard boundary could not be located');
  process.exit(1);
}
// The providers rendered into the card from LoginPanel belong to the same surface.
const loginInlineStyles = [
  ...identityUiInlineStyles(['LoginCard', 'SocialLoginLinks']),
  ...(loginPanelSource.slice(loginCardUse).match(/\bstyle\s*=/g) || []),
];

console.log(`[architecture] public auth inline styles: ${loginInlineStyles.length} / 0`);
if (loginInlineStyles.length > 0) {
  console.error('[architecture] public auth presentation must remain owned by semantic CSS classes');
  process.exit(1);
}

