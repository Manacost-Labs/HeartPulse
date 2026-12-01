export {
  createCoverAdminSsoRouter,
  createKolodahsAdminSsoRouter,
  createMailAdminSsoRouter,
  createManacostAdminSsoRouter,
  isKeyedAdminSsoAuthorize,
  kolodahsAdminSsoConfigFromEnv,
  mailAdminSsoConfigFromEnv,
  manacostAdminSsoConfigFromEnv,
} from './routes.js';
export type {
  CoverAdminSsoDependencies, KolodahsAdminSsoDependencies, MailAdminSsoDependencies, ManacostAdminSsoDependencies,
} from './shared.js';
