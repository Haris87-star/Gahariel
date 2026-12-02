export interface ApiBindings {
  APP_ENV?: string;
  APP_VERSION?: string;
  STORAGE_MODE?: string;
  ALLOWED_ORIGIN?: string;
  ASSETS?: Fetcher;
  DB?: D1Database;
}

export interface ApiVariables {
  requestId: string;
}

export type AppEnv = {
  Bindings: ApiBindings;
  Variables: ApiVariables;
};
