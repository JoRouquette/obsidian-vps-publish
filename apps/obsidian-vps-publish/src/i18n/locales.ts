import type { BaseWarning } from '../lib/bases/build-base-pages';
import type { BaseFailureReason } from '../lib/bases/extract-base-view';
export type Locale = 'en' | 'fr';

type ErrorTranslations = {
  failureToExportSettings: string;
};

type NoticeTranslations = {
  noFoldersConfigured: string;
  noPublishableNotes: string;
  publishing: string;
  publishingCompleted: string;
  publishingFailed: string;
  publishingFailedWithError: string;
  publishingCancelled: string;
  publicationAlreadyRunning: string;
  analyzingVault: string;
  uploadingNotesBatches: string;
  uploadingAssetsBatches: string;
  missingAssets: string;
  reportNoteFailed: string;
  dataviewNotDetected: string;
  completedIn: string;
  debugModeHint: string;
  keepFocusWarning: string;
  settingsMigrated: string;
  settingsMigrationWarnings: string;
};

type PublishResultTranslations = {
  published: string;
  publishedWithIssues: string;
  failed: string;
  notesSent: string;
  notesDeleted: string;
  attachments: string;
  diagnostics: string;
  extensionMismatch: string;
  missing: string;
  failedHint: string;
  rejected: string;
  base: string;
  close: string;
};

type PublishingStatsTranslations = {
  summary: string;
  separator: string;
  contentPublished: string;
  notes: string;
  errors: string;
  assets: string;
  assetErrors: string;
  notesPublished: string;
  notesIgnored: string;
  completedInSeconds: string;
  completedInMinutes: string;
  notesBatch: string;
  assetsBatch: string;
};

type CommonTranslations = {
  ok: string;
  cancel: string;
  yes: string;
  no: string;
  continue: string;
  confirm: string;
  delete: string;
  add: string;
  enabled: string;
  disabled: string;
  initializing: string;
  processing: string;
  vpsNumberFallback: string; // "VPS #{number}"
  save: string;
  saved: string;
  cancelled: string;
};

type PlaceholdersTranslations = {
  selectVps: string;
  vpsName: string;
  vpsUrl: string;
  apiKey: string;
  vaultFolder: string;
  routePath: string;
  assetsFolder: string;
  regexPattern: string;
  customIndexFile: string;
  frontmatterProperty: string;
  tagsList: string;
  enterVpsName: string;
  calloutStylesPaths: string;
};

type SessionErrorsTranslations = {
  startFailed: string;
  pluginOutdated: string;
  previewFailed: string;
  startFailedHint: string;
  uploadNotesFailed: string;
  uploadNotesFailedHint: string;
  uploadAssetsFailed: string;
  uploadAssetsFailedHint: string;
  finishFailed: string;
  finishFailedHint: string;
  staleBaseRevision: string;
  abortFailed: string;
  cleanupFailed: string;
  missingApiKey: string;
  missingApiKeyHint: string;
  invalidUrl: string;
  invalidUrlHint: string;
  missingVpsConfig: string;
  missingVpsName: string;
  confirmationMismatch: string;
  networkError: string;
  networkErrorHint: string;
  timeoutError: string;
  timeoutErrorHint: string;
};

type ConfirmationTranslations = {
  title: string;
  vpsLabel: string;
  notesLabel: string;
  assetsLabel: string;
  estimatedHint: string;
  deduplicationLabel: string;
  deduplicationDescription: string;
  publishButton: string;
  cancelButton: string;
};

type RoutesKeyboardTranslations = {
  moveUp: string;
  moveDown: string;
};

type IgnoreRulesDefaults = {
  publishingProperty: string;
  nonPublishingValue: string;
  draftProperty?: string;
  draftValue?: string;
  typeProperty: string;
  typeValue: string;
};

type LanguageTranslations = {
  title: string;
  label: string;
  description: string;
  /** Libellé de l'option « suivre la langue du système ». */
  system: string;
};

type VpsTranslations = {
  title: string;
  nameLabel: string;
  nameDescription: string;
  nameRequired: string;
  nameDuplicate: string;
  urlLabel: string;
  urlDescription: string;
  urlRequired: string;
  urlDuplicate: string;
  apiKeyLabel: string;
  apiKeyDescription: string;
  help: string;
  addButton: string;
  deleteButton: string;
  deleteLastForbidden: string;
  primaryBadge?: string;
  actionsTitle: string;
  actionsDescription: string;
  uploadButton: string;
  /** Titre de la page « Connexion » d un serveur (API déclarative). */
  connectionTitle: string;
  cleanupRulesTitle: string;
  cleanupRulesDescription: string;
  addCleanupRule: string;
  deleteCleanupRule: string;
  ruleNameLabel: string;
  rulePatternLabel: string;
  ruleReplacementLabel: string;
  ruleEnabledLabel: string;
  ruleEnabledTooltip: string;
  defaultRuleIndicator: string;
  customRootIndexLabel: string;
  customRootIndexDescription: string;
};

type CleanupRulesTranslations = {
  removeCodeBlocks: {
    name: string;
    description: string;
  };
};

type FoldersTranslations = {
  title: string;
  addButton: string;
  deleteButton: string;
  deleteLastForbidden: string;
  vaultLabel: string;
  vaultDescription: string;
  routeLabel: string;
  routeDescription: string;
  rulesHelp: string;
  vpsLabel: string;
  vpsDescription: string;
  foldersLabel: string;
  sanitizationTitle: string;
  sanitizationHelp?: string;
  defaultSanitizationRuleBanner: string;
  addSanitizationRule: string;
  deleteSanitizationRule: string;
  ruleNameLabel: string;
  rulePatternLabel: string;
  ruleReplacementLabel: string;
  ruleEnabledLabel: string;
  ignoredCleanupRulesTitle: string;
  ignoredCleanupRulesDescription: string;
  cleanupIgnoredTooltip: string;
  cleanupAppliedTooltip: string;
  customIndexLabel: string;
  customIndexDescription: string;
  flattenTreeLabel: string;
  flattenTreeDescription: string;
  additionalFilesLabel: string;
  additionalFilesDescription: string;
  additionalFilesEmpty: string;
  addAdditionalFileLabel: string;
  addAdditionalFileButton: string;
  addAdditionalFilePlaceholder: string;
  additionalFileDuplicate: string;
  // Enhanced UI translations
  searchPlaceholder: string;
  sortLabel: string;
  resetTooltip: string;
  noResults: string;
  resultCount: string;
  editButton: string;
  closeEditor: string;
  editingLabel: string;
  emptyFolderLabel: string;
  routePrefix: string;
  flattenedIndicator: string;
  customIndexIndicator: string;
  exceptionsIndicator: string;
  warningFlattenTree: string;
  advancedOptionsLabel: string;
  // Sort options
  sortFolderAsc: string;
  sortFolderDesc: string;
  sortRouteAsc: string;
  sortRouteDesc: string;
  sortCustomIndexDesc: string;
  sortFlattenedDesc: string;
  sortExceptionsDesc: string;
};

type RoutesTranslations = {
  /** Badge signalant des modifications de routes non enregistrées. */
  /** Barre d outils de l arbre de routes (toutes optionnelles : repli fourni dans le code). */
  searchLabel?: string;
  searchPlaceholder?: string;
  noResults?: string;
  collapseAll?: string;
  expandAll?: string;
  sortAlphabeticallyLabel?: string;
  sortAlphabeticallyDescription?: string;
  rootRouteHint?: string;
  indicatorCustomIndex?: string;
  indicatorAdditionalFiles?: string;
  indicatorFlatten?: string;
  unsavedBadge: string;
  addRootRoute: string;
  addChildRoute: string;
  editRoute: string;
  deleteRoute: string;
  deleteLastForbidden: string;
  routeConfiguration: string;
  segmentLabel: string;
  segmentDescription: string;
  displayNameLabel: string;
  displayNameDescription: string;
  displayNamePlaceholder: string;
  cannotMoveParentToChild: string;
};

type IgnoreRulesTranslations = {
  title: string;
  description?: string;
  help: string;
  globalTitle?: string;
  globalHelp?: string;
  perVpsTitle?: string;
  perVpsHelp?: string;
  addButton: string;
  deleteButton: string;
  propertyLabel: string;
  propertyDescription: string;
  valueLabel: string;
  valueDescription: string;
  modeValues: string;
  modeBoolean: string;
  rulesLabel: string;
  frontmatterKeysLabel: string;
  frontmatterKeysDescription: string;
  frontmatterKeysPlaceholder: string;
  tagsLabel: string;
  tagsDescription: string;
  tagsPlaceholder: string;
};

type TestConnectionTranslations = {
  label: string;
  notImplemented: string;
  failed: string;
  failedWithError: string;
  success: string;
  invalidConfig: string;
  invalidJson: string;
  missingApiKey: string;
  invalidUrl: string;
  resultPrefix: string;
  unexpectedResponsePrefix: string;
};

export type PluginTranslations = {
  name: string;
  commandPublish: string;
  commandCancelPublish: string;
  commandTestConnection: string;
  commandOpenSettings: string;
  commandOpenHelp: string;
  commandInsertNoPublishing: string;
  publishSuccess: string;
  publishError: string;
  noConfig: string;
  error: ErrorTranslations;
  progress: {
    parseVault: {
      label: string;
      start: string;
      success: string;
      error: string;
    };
    uploadNotes: {
      label: string;
      start: string;
      success: string;
      error: string;
    };
    uploadAssets: {
      label: string;
      start: string;
      success: string;
      error: string;
      skip: string;
    };
    finalizeSession: {
      label: string;
      start: string;
      success: string;
      error: string;
      phases: {
        queued: string;
        rebuildingNotes: string;
        renderingHtml: string;
        promotingContent: string;
        rebuildingIndexes: string;
        validatingLinks: string;
        completingPublication: string;
        completed: string;
        failed: string;
      };
    };
  };
};

export type VaultTranslations = {
  title: string;
  help: string;
  assetsFolderLabel: string;
  assetsFolderDescription: string;
  enableAssetsVaultFallbackLabel: string;
  enableAssetsVaultFallbackDescription: string;
  previewBeforePublishingLabel: string;
  previewBeforePublishingDescription: string;
  publicationReportFolderLabel: string;
  publicationReportFolderDescription: string;
};

export type AdvancedTranslations = {
  title: string;
  logLevelLabel: string;
  logLevelDescription: string;
  throttleMonitorLabel: string;
  throttleMonitorDescription: string;
  logLevelDebug: string;
  logLevelInfo: string;
  logLevelWarn: string;
  logLevelError: string;
  calloutStylesLabel: string;
  calloutStylesDescription: string;
  calloutStylesEmpty: string;
  calloutStylesRefresh: string;
  cleanup: {
    title: string;
    description: string;
    button: string;
    targetLabel: string;
    confirmTitle: string;
    confirmDescription: string;
    confirmCta: string;
    secondTitle: string;
    secondDescription: string;
    secondPlaceholder: string;
    secondCta: string;
    cancel: string;
    nameMismatch: string;
    missingVps: string;
    missingName: string;
    success: string;
    error: string;
  };
};

export type SettingsTranslations = {
  bases: {
    title: string;
    description: string;
    add: string;
    remove: string;
    entry: string;
    missing: string;
    outside: string;
    duplicate: string;
    unsupported: string;
    toggle: string;
    toggleDescription: string;
  };
  tabTitle: string;
  errors: {
    missingVpsConfig: string;
    validationFailed: string;
  };
  defaults: {
    ignoreRules: IgnoreRulesDefaults;
  };
  language: LanguageTranslations;
  vps: VpsTranslations;
  folders: FoldersTranslations;
  routes: RoutesTranslations;
  cleanupRules: CleanupRulesTranslations;
  ignoreRules: IgnoreRulesTranslations;
  testConnection: TestConnectionTranslations;
  vault: VaultTranslations;
  advanced: AdvancedTranslations;
};

export type HelpSection = {
  title: string;
  content: string;
  examples?: Array<{ code: string; description: string }>;
};

export type HelpTranslations = {
  title: string;
  tocLabel?: string;
  introduction: string;
  sections: {
    publishing: HelpSection;
    noPublishing: HelpSection;
    frontmatter: HelpSection;
    wikilinks: HelpSection;
    assets: HelpSection;
    dataview: HelpSection;
    math: HelpSection;
    leaflet: HelpSection;
    bases: HelpSection;
    markdown: HelpSection;
  };
  footer: {
    docsText: string;
    docsLinkText: string;
    docsLink?: string;
  };
  closeButton: string;
  settingsButtonLabel: string;
  settingsButtonDescription: string;
};

export type Translations = {
  plugin: PluginTranslations;
  settings: SettingsTranslations;
  help: HelpTranslations;
  notice: NoticeTranslations;
  publishingStats: PublishingStatsTranslations;
  publishResult: PublishResultTranslations;
  common: CommonTranslations;
  placeholders: PlaceholdersTranslations;
  sessionErrors: SessionErrorsTranslations;
  publicationPreview: {
    title: string;
    summary: string;
    added: string;
    removed: string;
    properties: string;
    noProperties: string;
    confirmButton: string;
    cancelButton: string;
  };
  publicationReportNote: {
    intro: string;
    succeeded: string;
    failed: string;
    errors: string;
    brokenLinks: string;
    missingAssets: string;
    ignoredNotes: string;
    bases: string;
    baseWarnings: string;
    baseReasons: Record<BaseFailureReason, string>;
    baseWarningReasons: Record<BaseWarning, string>;
    warnings: string;
    timings: string;
  };
  massDelete: {
    title: string;
    description: string;
    detail: string;
    emptyVault: string;
    confirmButton: string;
    cancelButton: string;
  };
  confirmation: ConfirmationTranslations;
  routesKeyboard: RoutesKeyboardTranslations;
};

export const en: Translations = {
  plugin: {
    name: 'Publish to VPS',
    commandPublish: 'Launch publishing to VPS',
    commandCancelPublish: 'Cancel publish',
    commandTestConnection: 'Test connection',
    commandOpenSettings: 'Settings',
    commandOpenHelp: 'Help',
    commandInsertNoPublishing: 'Mark as do-not-publish',
    publishSuccess: 'Done! Content published.',
    publishError: 'Publish failed. Check console for details.',
    noConfig: 'No VPS configured yet.',
    error: {
      failureToExportSettings: 'Could not export settings.',
    },
    progress: {
      parseVault: {
        label: 'Reading vault',
        start: 'Reading your notes...',
        success: 'Notes ready',
        error: 'Could not read vault',
      },
      uploadNotes: {
        label: 'Sending notes',
        start: 'Sending notes...',
        success: 'Notes sent',
        error: 'Could not send notes',
      },
      uploadAssets: {
        label: 'Sending files',
        start: 'Sending images and files...',
        success: 'Files sent',
        error: 'Could not send files',
        skip: 'No files to send',
      },
      finalizeSession: {
        label: 'Finishing up',
        start: 'Wrapping up...',
        success: 'All done',
        error: 'Could not finish',
        phases: {
          queued: 'Queued on server',
          rebuildingNotes: 'Rebuilding notes',
          renderingHtml: 'Rendering HTML',
          promotingContent: 'Promoting content',
          rebuildingIndexes: 'Rebuilding indexes',
          validatingLinks: 'Validating links',
          completingPublication: 'Completing publication',
          completed: 'Publication completed',
          failed: 'Publication failed',
        },
      },
    },
  },
  settings: {
    bases: {
      title: 'Bases',
      description:
        'Base files published as pages: their table views, with the published notes only. The file must be in a published folder.',
      add: 'Add a base',
      remove: 'Remove from the list',
      entry: 'Base file {number}',
      missing: 'File not found.',
      outside: 'Not a base file of a published folder.',
      duplicate: 'Already in the list.',
      unsupported: 'Requires Obsidian 1.16.2 or later.',
      toggle: 'Publish bases',
      toggleDescription:
        'Publishes the bases listed on each VPS connection page. When turned off, their pages leave the site at the next publication.',
    },
    tabTitle: 'Publish to VPS',
    errors: {
      missingVpsConfig: 'No VPS found for folder: ',
      validationFailed: 'Route configuration error:',
    },
    defaults: {
      ignoreRules: {
        publishingProperty: 'publish',
        nonPublishingValue: 'false',
        draftProperty: 'draft',
        draftValue: 'true',
        typeProperty: 'type',
        typeValue: 'Dashboard',
      },
    },
    language: {
      title: 'Language selection',
      label: 'Language',
      description: 'Choose plugin language.',
      system: 'System',
    },
    vps: {
      title: 'VPS configuration',
      addButton: 'Add VPS',
      connectionTitle: 'Connection',
      deleteButton: 'Delete VPS',
      deleteLastForbidden: 'At least one VPS is required',
      primaryBadge: 'Primary',
      nameLabel: 'Name',
      nameDescription: 'Internal name for this VPS.',
      nameRequired: 'VPS name is required',
      nameDuplicate: 'VPS name already exists',
      urlLabel: 'URL',
      urlDescription: 'Example: https://notes.mydomain.com',
      urlRequired: 'VPS URL is required',
      urlDuplicate: 'VPS URL already exists',
      apiKeyLabel: 'API key',
      apiKeyDescription: 'Key used to authenticate uploads.',
      help: 'HTTP requests to /api/upload will use this URL and API key.',
      actionsTitle: 'Actions',
      actionsDescription: 'Test connection or upload to this VPS',
      uploadButton: 'Upload to this VPS',
      cleanupRulesTitle: 'Content Cleanup Rules',
      cleanupRulesDescription:
        'Rules applied to clean content before publishing. Folders can opt-out of specific rules.',
      addCleanupRule: 'Add cleanup rule',
      deleteCleanupRule: 'Delete rule',
      ruleNameLabel: 'Rule name',
      rulePatternLabel: 'Pattern (regex)',
      ruleReplacementLabel: 'Replacement',
      ruleEnabledLabel: 'Enabled',
      ruleEnabledTooltip: 'Toggle to enable or disable this rule',
      defaultRuleIndicator: 'Default rule (read-only)',
      customRootIndexLabel: 'Custom Root Index File',
      customRootIndexDescription:
        'Optional: Select a file from your vault to use as the root index page (/) for this VPS.',
    },
    folders: {
      title: 'Folders to publish',
      addButton: 'Add folder',
      deleteButton: 'Delete folder',
      deleteLastForbidden: 'At least one folder is required per VPS.',
      vaultLabel: 'Vault folder',
      vaultDescription: 'Example: Blog, Notes/Docs, etc.',
      routeLabel: 'Site route',
      routeDescription: 'Example: /blog, /docs, etc.',
      rulesHelp: 'Notes whose frontmatter matches the ignore rules below will not be published.',
      vpsLabel: 'Target VPS',
      vpsDescription: 'Select which VPS configuration this folder publishes to.',
      foldersLabel: 'Folders',
      sanitizationTitle: 'Sanitization rules',
      sanitizationHelp: 'Define regex-based rules applied to note content before publishing.',
      defaultSanitizationRuleBanner: 'Default rule (uneditable)',
      addSanitizationRule: 'Add rule',
      deleteSanitizationRule: 'Delete rule',
      ruleNameLabel: 'Rule name',
      rulePatternLabel: 'Pattern (regex)',
      ruleReplacementLabel: 'Replacement',
      ruleEnabledLabel: 'Enabled',
      ignoredCleanupRulesTitle: 'Ignored Cleanup Rules',
      ignoredCleanupRulesDescription:
        'Select which VPS cleanup rules should NOT be applied to this folder',
      cleanupIgnoredTooltip: 'Ignored by this folder',
      cleanupAppliedTooltip: 'Applied to this folder',
      customIndexLabel: 'Custom Index File',
      customIndexDescription:
        "Optional: Select a file from your vault to prepend to this folder's generated index page.",
      flattenTreeLabel: 'Flatten Tree',
      flattenTreeDescription:
        'If enabled, all notes in subfolders are published as direct children of this folder, and subfolders are hidden in navigation. URLs: routeBase/<slug> (no subfolder segments). Warning: notes with the same filename in different subfolders will conflict.',
      additionalFilesLabel: 'Additional Files',
      additionalFilesDescription:
        'Files published at the root of this folder route, regardless of their actual location in the vault',
      additionalFilesEmpty: 'No additional files',
      addAdditionalFileLabel: 'Add file to this folder',
      addAdditionalFileButton: '+ Add file',
      addAdditionalFilePlaceholder: 'Select a file...',
      additionalFileDuplicate: 'This file is already in the list',
      // Enhanced UI translations
      searchPlaceholder: 'Search folders...',
      sortLabel: 'Sort by',
      resetTooltip: 'Reset filters',
      noResults: 'No results found',
      resultCount: '{count} result{plural}',
      editButton: 'Edit',
      closeEditor: 'Close editor',
      editingLabel: 'Editing: {name}',
      emptyFolderLabel: '(Empty folder #{index})',
      routePrefix: 'Route: ',
      flattenedIndicator: '📁 Flattened',
      customIndexIndicator: '📄 Custom Index',
      exceptionsIndicator: '🚫 {count} exception{plural}',
      warningFlattenTree:
        'Flattening the tree can cause slug conflicts if multiple notes share the same filename. Ensure unique names or handle conflicts manually.',
      advancedOptionsLabel: 'Advanced options',
      // Sort options
      sortFolderAsc: 'Sort: Folder (A-Z)',
      sortFolderDesc: 'Sort: Folder (Z-A)',
      sortRouteAsc: 'Sort: Route (A-Z)',
      sortRouteDesc: 'Sort: Route (Z-A)',
      sortCustomIndexDesc: 'Sort: Custom Index (Yes first)',
      sortFlattenedDesc: 'Sort: Flattened (Yes first)',
      sortExceptionsDesc: 'Sort: Exceptions (Most first)',
    },
    routes: {
      searchLabel: 'Search',
      searchPlaceholder: 'Segment, name or folder',
      noResults: 'No route matches this search',
      collapseAll: 'Collapse all',
      expandAll: 'Expand all',
      sortAlphabeticallyLabel: 'Sort root routes alphabetically',
      sortAlphabeticallyDescription:
        'Display only. Child routes always keep the order you give them.',
      rootRouteHint: 'site root',
      indicatorCustomIndex: 'Custom index file',
      indicatorAdditionalFiles: 'Additional files',
      indicatorFlatten: 'Flattened tree',
      unsavedBadge: 'Unsaved changes',
      addRootRoute: 'Add root route',
      addChildRoute: '+ Child',
      editRoute: 'Edit',
      deleteRoute: 'Delete',
      deleteLastForbidden: 'Cannot delete last root route',
      routeConfiguration: 'Route Configuration',
      segmentLabel: 'Segment',
      segmentDescription:
        'URL segment for this route (e.g., "blog", "docs"). Leave empty for root.',
      displayNameLabel: 'Display Name',
      displayNameDescription:
        'Optional: Custom name for navigation and breadcrumbs. If not set, the segment will be humanized (e.g., "api-docs" → "Api Docs").',
      displayNamePlaceholder: 'Inferred from segment if empty',
      cannotMoveParentToChild: 'Cannot move a parent route into its own child',
    },
    cleanupRules: {
      removeCodeBlocks: {
        name: 'Remove fenced code blocks',
        description: 'Removes all code blocks (``` or ~~~) from the content before publishing',
      },
    },
    ignoreRules: {
      title: 'Ignore rules',
      description: 'Notes with these frontmatter properties will be ignored during publishing.',
      help: 'You can define global rules based on frontmatter properties and values.',
      globalTitle: 'Global rules (all VPS)',
      globalHelp: 'These rules apply to all VPS configurations.',
      perVpsTitle: 'Per-VPS rules',
      perVpsHelp: 'Define specific ignore rules for each VPS.',
      addButton: 'Add ignore rule',
      deleteButton: 'Delete ignore rule',
      propertyLabel: 'Frontmatter property',
      propertyDescription: 'Property to inspect in the frontmatter.',
      valueLabel: 'Value(s) to ignore',
      valueDescription: 'Comma-separated list of values to ignore for this property.',
      modeValues: 'Ignore specific values',
      modeBoolean: 'Ignore if equal (true/false)',
      rulesLabel: 'Ignore Rules',
      frontmatterKeysLabel: 'Frontmatter keys to hide',
      frontmatterKeysDescription:
        'These frontmatter properties are hidden in the published properties card and in inline Dataview queries. They stay in the note for aliases, tags, SEO and routing.',
      frontmatterKeysPlaceholder: 'e.g. publish, draft, private',
      tagsLabel: 'Tags to exclude',
      tagsDescription: 'These tags will be removed from notes before publishing.',
      tagsPlaceholder: 'e.g. draft, private, internal',
    },
    testConnection: {
      label: 'Test connection',
      notImplemented: 'Connection test not implemented yet.',
      failed: 'Connection test failed.',
      failedWithError: 'Connection test failed: {error}',
      success: 'Connection test succeeded.',
      invalidConfig: 'Invalid VPS configuration.',
      invalidJson: 'Invalid JSON response.',
      missingApiKey: 'Missing API key.',
      invalidUrl: 'Invalid URL.',
      resultPrefix: 'Test connection result: ',
      unexpectedResponsePrefix: 'Unexpected response from server: ',
    },
    vault: {
      title: 'Vault & assets',
      help: 'Global settings related to the vault: assets folder and fallback.',
      assetsFolderLabel: 'Assets folder in vault',
      assetsFolderDescription:
        'Folder in the vault where assets (images, files) are located. Example: Assets, Media, etc.',
      publicationReportFolderLabel: 'Publication report folder',
      publicationReportFolderDescription:
        'Writes a report note there after each publication. Empty: no report. The report notes are never published.',
      previewBeforePublishingLabel: 'Preview before publishing',
      previewBeforePublishingDescription:
        'Show the pages added and removed and the visible properties, then ask to confirm. Requires an up-to-date server.',
      enableAssetsVaultFallbackLabel: 'Allow system to fallback on vault root',
      enableAssetsVaultFallbackDescription:
        'If enabled, when an asset is not found in the specified folder, the system will look for it in the vault root and in all folders.',
    },
    advanced: {
      title: 'Advanced settings',
      logLevelLabel: 'Log level',
      logLevelDescription: 'From debug (verbose) to warning (default). Applied immediately.',
      throttleMonitorLabel: 'Monitor background slowdown',
      throttleMonitorDescription:
        'While publishing, logs the stalls of the window, mostly when it is in the background, and adds a summary to the result. For visibility and focus changes, set the log level to debug and show verbose messages in the console.',
      logLevelDebug: 'Debug (verbose)',
      logLevelInfo: 'Info',
      logLevelWarn: 'Warning (default)',
      logLevelError: 'Error only',
      calloutStylesLabel: 'Callout CSS snippets',
      calloutStylesDescription:
        'Select which snippets from your vault snippets folder to send to the server. They will be parsed to extract callout colors and icons.',
      calloutStylesEmpty: 'No CSS files found in your snippets folder.',
      calloutStylesRefresh: 'Refresh',
      cleanup: {
        title: 'VPS cleanup',
        description:
          'Delete all published content and assets on the selected VPS. This cannot be undone.',
        button: 'Clean VPS',
        targetLabel: 'Target VPS',
        confirmTitle: 'Confirm VPS cleanup',
        confirmDescription:
          'This will permanently delete every page, manifest, search index and asset stored on the VPS. Visitors will see an empty site until you publish again. This action is irreversible.',
        confirmCta: 'I understand, continue',
        secondTitle: 'Type VPS name to confirm',
        secondDescription:
          'Type the VPS name "{name}" exactly (case sensitive). Copy/paste is disabled to ensure manual confirmation.',
        secondPlaceholder: 'Enter VPS name',
        secondCta: 'Confirm cleanup',
        cancel: 'Cancel',
        nameMismatch: 'The entered value does not match the VPS name.',
        missingVps: 'No VPS configuration available for cleanup.',
        missingName: 'Please set a VPS name before running a cleanup.',
        success: 'VPS content and assets have been deleted.',
        error: 'VPS cleanup failed.',
      },
    },
  },
  help: {
    title: 'Help & Documentation',
    tocLabel: 'Jump to: ',
    introduction:
      'This plugin allows you to publish your Obsidian vault content to a self-hosted VPS. Here are the key features and syntax supported.',
    sections: {
      publishing: {
        title: 'Publishing Control',
        content:
          'By default, all notes in configured folders are published unless they match ignore rules.\n\nYou can control publication using frontmatter properties or inline markers.',
        examples: [
          {
            code: '---\npublish: false\n---',
            description: 'Excludes this note from publishing',
          },
          {
            code: '---\ndraft: true\n---',
            description: 'Marks note as draft (excluded if draft rule is configured)',
          },
        ],
      },
      noPublishing: {
        title: 'Section Exclusion with ^no-publishing',
        content:
          'You can exclude specific sections from publication using the ^no-publishing marker.\n\nWhen a line contains ^no-publishing, the plugin removes content up to the previous delimiter:\n1. Horizontal rule (---, ***, ___) if present (highest priority)\n2. Previous header (ATX # headers or Setext underlined headings) if no horizontal rule\n3. Start of document if no delimiter found\n\nThe marker is ignored inside fenced code blocks and indented code blocks. Leading and trailing blank lines are trimmed after removal.',
        examples: [
          {
            code: '## Public Header\nPublic content\n\n---\n\nPrivate content\n^no-publishing\n\n## Next Section',
            description: 'Only content between --- and marker is removed. Header is kept.',
          },
          {
            code: '## Private Header\nPrivate content\n^no-publishing\n\n## Public Section',
            description: 'Both header and content are removed (no horizontal rule present).',
          },
          {
            code: '^no-publishing\n\n## First Header\nPublic content',
            description: 'Marker at document start: only the marker is removed.',
          },
          {
            code: '## Private Header\n^no-publishing\n\n## Public Header',
            description: 'Header at document start: private header and marker removed.',
          },
        ],
      },
      frontmatter: {
        title: 'Frontmatter Properties',
        content:
          'Frontmatter properties control note behavior and can be used for filtering.\n\nYou can configure which properties to exclude or use as ignore rules in settings.',
        examples: [
          {
            code: '---\ntitle: My Note\ntags: [blog, tech]\npublish: true\n---',
            description: 'Standard frontmatter with title, tags, and publish flag',
          },
          {
            code: '---\ntype: Dashboard\n---',
            description: 'Notes with type: Dashboard are excluded by default',
          },
        ],
      },
      wikilinks: {
        title: 'Wikilinks & Internal Links',
        content:
          'The plugin automatically resolves Obsidian wikilinks to proper URLs.\n\nSupported formats: [[Note]], [[Note|Display Text]], [[Note#Header]], [[Folder/Note]]',
        examples: [
          {
            code: 'See [[Other Note]] for details.',
            description: 'Simple wikilink → converted to proper link',
          },
          {
            code: 'Check [[Deep Concepts#Section|this section]]',
            description: 'Wikilink with header and custom text',
          },
        ],
      },
      assets: {
        title: 'Assets & Images',
        content:
          'Images and attachments are automatically detected and uploaded.\n\nSupported: ![[image.png]], ![alt](path/image.jpg), embedded PDFs, etc.\n\nAssets folder can be configured in settings.',
        examples: [
          {
            code: '![[screenshot.png]]',
            description: 'Obsidian-style image embed',
          },
          {
            code: '![diagram](assets/diagram.svg)',
            description: 'Markdown-style image with path',
          },
        ],
      },
      dataview: {
        title: 'Dataview Support',
        content:
          'Dataview queries are executed and rendered to HTML before publishing.\n\nSupported: inline queries (=this.property), dataview blocks, dataviewjs, and custom views (dv.view()).\n\nValues of =this.property queries: list items are joined with ", " and nested objects are shown as JSON. join(this.property, sep) follows the same rules for each item. The frontmatter keys listed in the settings are hidden in the published properties card and in inline queries: a query on one renders nothing, and a displayed object is rendered without them. The keys stay in the note, so aliases, tags, SEO and routing keep working.',
        examples: [
          {
            code: '`= this.title`',
            description: 'Inline dataview query',
          },
          {
            code: '```dataview\nLIST FROM #tag\n```',
            description: 'Dataview block query',
          },
          {
            code: '```dataviewjs\nawait dv.view("my-view", {param: "value"})\n```',
            description: 'DataviewJS custom view',
          },
        ],
      },
      math: {
        title: 'Math & LaTeX',
        content:
          'Math expressions are rendered server-side with KaTeX before publishing.\n\nSupported: block math with `$$ ... $$`. Inline math with `$...$` is also supported when used in normal text.\n\nThe published site only injects the generated HTML, so rendering stays compatible with SSR and hydration.',
        examples: [
          {
            code: '$$\n\\textnormal{DD psionique} = 8 + \\textnormal{proficiency bonus} + \\textnormal{ability modifier}\n$$',
            description: 'Display formula rendered as KaTeX before upload',
          },
          {
            code: 'Energy: $E = mc^2$',
            description: 'Inline math rendered in the surrounding paragraph',
          },
        ],
      },
      leaflet: {
        title: 'Leaflet Maps',
        content:
          'Leaflet code blocks are detected and preserved for client-side rendering.\n\nMaps will be interactive on the published site.\n\nThe `id` property is mandatory. Lines starting with `#` are treated as comments.\n\nSupported properties: `id`, `lat`, `long` (or `lon`), `defaultZoom`, `minZoom`, `maxZoom`, `zoomDelta`, `height`, `width`, `darkMode`, `noScrollZoom`, `lock`, `marker`, `image`, `tileServer`, `unit`, `scale`.\n\nMarkers accept YAML-like list syntax: `marker: - [type, lat, long, [[Link]]]`.',
        examples: [
          {
            code: '```leaflet\nid: map-1\nlat: 48.8566\nlong: 2.3522\ndefaultZoom: 13\nmarker: default, 48.8566, 2.3522, [[Paris]]\n```',
            description: 'Map with a marker linking to a page',
          },
          {
            code: '```leaflet\nid: fantasy-map\nimage: [[world-map.png]]\nscale: 1000\ndarkMode: true\n```',
            description: 'Image overlay map (fantasy/custom map)',
          },
        ],
      },
      bases: {
        title: 'Obsidian Bases',
        content:
          'A .base file listed on a VPS connection page is published as a page, with one table per table view. It must be in a published folder. Requires Obsidian 1.16.2 or later, the Bases core plugin and the "Publish bases" setting.\n\nRows and links of notes that are not published are removed. Excluded properties and tags are removed.\n\nWarning: a formula that reads another note or an excluded property can still expose a value.',
        examples: [
          {
            code: 'filters:\n  and:\n    - type == "book"\nviews:\n  - type: table\n    name: Books\n    order:\n      - file.name\n      - author',
            description: 'Each table view becomes a table of the page',
          },
        ],
      },
      markdown: {
        title: 'Markdown Rendering',
        content:
          'Advanced Markdown features are fully supported:\n\n• Wikilinks to headings: [[#Heading]] or [[Page#Heading]]\n• Wikilinks to block IDs: [[#^block-id]] or [[Page#^block-id]]\n• Footnotes with CSS-safe IDs: [^1]\n• Tags filtering: Inline tags configured in Settings > Ignore Rules > Tags are automatically removed from rendered HTML (headings, blockquotes, paragraphs, etc.)\n\nBlock IDs become HTML anchors and stay hidden in rendered content. The reserved marker ^no-publishing is excluded from anchor navigation.\n\nAll these features work seamlessly with Obsidian syntax.',
        examples: [
          {
            code: '[[#Introduction]] or [[Page#Section]]\n[[#^37066d]] or [[Page#^quote-block]]',
            description: 'Link to a heading or a block ID in the current page or another page',
          },
          {
            code: 'Text with footnote[^1]\n\n[^1]: Footnote content',
            description: 'Footnotes are rendered with proper CSS IDs',
          },
          {
            code: '# Title #todo\n> #note Quote text',
            description: 'Tags listed in Settings > Ignore Rules are removed (e.g., #todo, #note)',
          },
        ],
      },
    },
    footer: {
      docsText: 'For complete documentation, visit:',
      docsLinkText: 'GitHub Repository',
      docsLink: 'https://github.com/JoRouquette/obsidian-vps-publish',
    },
    closeButton: 'Close',
    settingsButtonLabel: 'Help & Documentation',
    settingsButtonDescription: 'Open help modal with syntax examples and documentation',
  },
  notice: {
    noFoldersConfigured: 'No folders configured for publishing.',
    noPublishableNotes: 'No publishable notes to upload.',
    reportNoteFailed: 'The publication report note could not be written.',
    publishing: 'Publishing to VPS',
    publishingCompleted: '✅ {label} completed in {duration}',
    publishingFailed: 'Publishing failed',
    publishingFailedWithError: '❌ Publishing failed: {error}\n\nCheck console for details.',
    publishingCancelled: 'Publishing cancelled by user.',
    publicationAlreadyRunning: 'A publication is already running.',
    analyzingVault: '🔍 Analyzing vault notes...',
    uploadingNotesBatches: '📤 Uploading notes in {count} batch{plural}...',
    uploadingAssetsBatches: '📤 Uploading assets in {count} batch{plural}...',
    missingAssets:
      '⚠️ {count} asset(s) not found in vault.\nCheck that your assets folder "{assetsFolder}" is correct, or enable "Vault Fallback" in settings.',
    dataviewNotDetected:
      '⚠️ Dataview plugin not detected. Dataview blocks will show as errors on the site.',
    completedIn: 'completed in',
    debugModeHint: '\n\n💡 Enable debug logging to see detailed performance metrics.',
    keepFocusWarning:
      '⚠️ Keep this window focused during publishing to avoid delays. Switching tabs or minimizing may slow down the process.',
    settingsMigrated:
      'Your VPS configuration was migrated to the new route-based model (breaking change).',
    settingsMigrationWarnings:
      'The migration to the route-based model reported problems. Check your routes and see the console for details.',
  },
  publishResult: {
    published: 'Published',
    publishedWithIssues: 'Published with {count} issue(s)',
    failed: 'Publishing failed',
    notesSent: 'Notes sent',
    notesDeleted: 'Notes removed',
    attachments: 'Attached files published',
    diagnostics: 'Performance details',
    extensionMismatch:
      'Not published: the content is a .{extension} file. Rename it to .{extension} and update the links.',
    missing: 'Not found. Check the link in {note} and the assets folder setting.',
    failedHint: 'Open the developer console for details.',
    rejected: 'Not published: {detail}. Publish again once the cause is fixed.',
    base: 'Base removed from the site: {reason}',
    close: 'Close',
  },
  publishingStats: {
    summary: '📊 Publishing Summary',
    separator: '─────────────────────',
    contentPublished: '📝 Content Published:',
    notes: 'Notes: {count}',
    errors: 'Errors: {count}',
    assets: 'Assets: {count}',
    assetErrors: 'Asset errors: {count}',
    notesPublished: '✅ {count} notes published',
    notesIgnored: 'ℹ️ {count} notes excluded by ignore rules',
    completedInSeconds: 'Completed in {seconds}s',
    completedInMinutes: 'Completed in {minutes}m {seconds}s',
    notesBatch: 'Notes batch {current}/{total}',
    assetsBatch: 'Assets batch {current}/{total}',
  },
  common: {
    ok: 'OK',
    cancel: 'Cancel',
    yes: 'Yes',
    no: 'No',
    continue: 'Continue',
    confirm: 'Confirm',
    delete: 'Delete',
    add: 'Add',
    enabled: 'Enabled',
    disabled: 'Disabled',
    initializing: 'Initializing...',
    processing: 'Processing...',
    vpsNumberFallback: 'VPS #{number}',
    save: 'Save',
    saved: 'Saved',
    cancelled: 'Cancelled',
  },
  placeholders: {
    selectVps: 'Select a VPS to target...',
    vpsName: 'VPS',
    vpsUrl: 'https://...',
    apiKey: '********',
    vaultFolder: 'Blog',
    routePath: '/blog',
    assetsFolder: 'assets',
    regexPattern: 'e.g. ```[\\s\\S]*?```',
    customIndexFile: 'folder/custom-index.md',
    frontmatterProperty: 'e.g. publish, draft, private',
    tagsList: 'e.g. draft, private, internal',
    enterVpsName: 'Enter VPS name',
    calloutStylesPaths: 'snippets/callouts.css',
  },
  publicationPreview: {
    title: 'Publish these changes?',
    summary:
      'Pages added: {added}, sent again: {modified}, removed: {removed}. Published before: {total}.',
    added: 'Added notes',
    removed: 'Removed pages',
    properties: 'Properties shown on the site, among the notes sent',
    noProperties: 'No property of the notes sent is shown on the site.',
    confirmButton: 'Publish',
    cancelButton: 'Cancel',
  },
  publicationReportNote: {
    intro: 'Publication report for {vps}.',
    succeeded: 'The publication succeeded.',
    failed: 'The publication failed.',
    errors: 'Errors',
    brokenLinks: 'Broken links, on the pages sent',
    missingAssets: 'Files not found in the vault',
    ignoredNotes: 'Notes not published',
    bases: 'Bases removed from the site',
    baseWarnings: 'Base warnings',
    baseReasons: {
      'not-published-folder': 'it is not in a published folder.',
      missing: 'the file was not found. Check the list of bases.',
      read: 'it could not be read.',
      format: 'its format is not recognised.',
      'no-table-view': 'it has no table view.',
      'bases-disabled': 'enable the Bases core plugin, then restart Obsidian.',
      version: 'Obsidian 1.16.2 or later is required.',
      'cache-incomplete': 'Obsidian had not finished indexing the vault.',
      'vault-moving': 'the vault kept changing while it was read.',
      timeout: 'Obsidian gave no result in time.',
      'route-taken': 'another page already has its address. Rename the file.',
    },
    baseWarningReasons: {
      'error-value': 'a formula fails for some rows: their cells are empty.',
      'view-skipped': 'only the table views are published.',
      'newer-version': 'this Obsidian version is not verified: check the rows of the page.',
    },
    warnings: 'Server warnings',
    timings: 'Time per server phase',
  },
  massDelete: {
    title: 'Remove a large part of the site?',
    description: 'This publication would remove many published pages. Nothing has been published.',
    detail: 'Pages removed: {removed} of {total} published.',
    emptyVault: 'The list of publishable notes of the vault is empty: check your folders.',
    confirmButton: 'Publish and remove',
    cancelButton: 'Cancel',
  },
  sessionErrors: {
    startFailed: 'Failed to start session',
    pluginOutdated:
      'The server no longer accepts this plugin version. Update the plugin, then publish again.',
    previewFailed:
      'The preview failed. Nothing has been published. Update the server, or turn the preview off.',
    startFailedHint: 'Check your VPS URL and ensure the server is running.',
    uploadNotesFailed: 'Failed to upload notes',
    uploadNotesFailedHint: 'The server rejected the notes. Check your API key and try again.',
    uploadAssetsFailed: 'Failed to upload assets',
    uploadAssetsFailedHint: 'Some files may be too large or unsupported. Check server logs.',
    finishFailed: 'Failed to finalize session',
    finishFailedHint:
      'The server could not complete the publish. Try again or check server status.',
    staleBaseRevision: 'The site was published in the meantime: publish again.',
    abortFailed: 'Failed to abort session',
    cleanupFailed: 'Failed to cleanup VPS',
    missingApiKey: 'API key is missing',
    missingApiKeyHint: 'Add your API key in Settings → VPS Configuration.',
    invalidUrl: 'Invalid VPS URL',
    invalidUrlHint: 'Check the URL format (e.g., https://notes.example.com).',
    missingVpsConfig: 'No VPS configured',
    missingVpsName: 'VPS name is required',
    confirmationMismatch: 'Confirmation name does not match',
    networkError: 'Network connection failed',
    networkErrorHint: 'Check your internet connection and firewall settings.',
    timeoutError: 'Request timed out',
    timeoutErrorHint: 'The server took too long to respond. Try again later.',
  },
  confirmation: {
    title: 'Confirm Publication',
    vpsLabel: 'Target',
    notesLabel: 'Notes',
    assetsLabel: 'Assets',
    estimatedHint: 'Counts are estimated. Actual numbers may differ after parsing.',
    deduplicationLabel: 'Enable deduplication',
    deduplicationDescription:
      'Disable this to republish and overwrite every planned note and asset.',
    publishButton: 'Publish',
    cancelButton: 'Cancel',
  },
  routesKeyboard: {
    moveUp: 'Move up',
    moveDown: 'Move down',
  },
};

export const fr: Translations = {
  plugin: {
    name: 'Publier sur mon site',
    commandPublish: 'Publier',
    commandCancelPublish: 'Annuler',
    commandTestConnection: 'Tester la connexion',
    commandOpenSettings: 'Paramètres',
    commandOpenHelp: 'Aide',
    commandInsertNoPublishing: 'Marquer comme non-publiable',
    publishSuccess: 'Terminé ! Contenu publié.',
    publishError: 'Échec. Voir la console pour les détails.',
    noConfig: 'Aucun VPS configuré.',
    error: {
      failureToExportSettings: 'Export impossible.',
    },
    progress: {
      parseVault: {
        label: 'Lecture',
        start: 'Lecture de vos notes...',
        success: 'Notes prêtes',
        error: 'Lecture impossible',
      },
      uploadNotes: {
        label: 'Envoi notes',
        start: 'Envoi des notes...',
        success: 'Notes envoyées',
        error: 'Envoi impossible',
      },
      uploadAssets: {
        label: 'Envoi fichiers',
        start: 'Envoi des images et fichiers...',
        success: 'Fichiers envoyés',
        error: 'Envoi impossible',
        skip: 'Aucun fichier à envoyer',
      },
      finalizeSession: {
        label: 'Finalisation',
        start: 'Finalisation...',
        success: 'Terminé',
        error: 'Finalisation impossible',
        phases: {
          queued: 'En attente sur le serveur',
          rebuildingNotes: 'Reconstruction des notes',
          renderingHtml: 'Rendu HTML',
          promotingContent: 'Promotion du contenu',
          rebuildingIndexes: 'Reconstruction des index',
          validatingLinks: 'Validation des liens',
          completingPublication: 'Finalisation de la publication',
          completed: 'Publication terminée',
          failed: 'Publication échouée',
        },
      },
    },
  },
  settings: {
    bases: {
      title: 'Bases',
      description:
        'Fichiers .base publiés en pages : leurs vues table, avec les seules notes publiées. Le fichier doit être dans un dossier publié.',
      add: 'Ajouter une base',
      remove: 'Retirer de la liste',
      entry: 'Fichier de base {number}',
      missing: 'Fichier introuvable.',
      outside: 'Ce n’est pas une base d’un dossier publié.',
      duplicate: 'Déjà dans la liste.',
      unsupported: 'Demande Obsidian 1.16.2 ou plus récent.',
      toggle: 'Publier les bases',
      toggleDescription:
        'Publie les bases listées sur la page Connexion de chaque VPS. Désactivé, leurs pages quittent le site à la publication suivante.',
    },
    tabTitle: 'Publier sur mon site',
    errors: {
      missingVpsConfig: 'Aucun VPS pour ce dossier : ',
      validationFailed: 'Erreur de configuration :',
    },
    defaults: {
      ignoreRules: {
        publishingProperty: 'publish',
        nonPublishingValue: 'false',
        draftProperty: 'brouillon',
        draftValue: 'true',
        typeProperty: 'type',
        typeValue: 'Dashboard',
      },
    },
    language: {
      title: 'Sélection de la langue',
      label: 'Langue',
      description: 'Choisir la langue du plugin.',
      system: 'Système',
    },
    vps: {
      title: 'Configuration du VPS',
      addButton: 'Ajouter un VPS',
      connectionTitle: 'Connexion',
      deleteButton: 'Supprimer le VPS',
      deleteLastForbidden: 'Au moins un VPS est requis',
      primaryBadge: 'Principal',
      nameLabel: 'Nom',
      nameDescription: 'Nom interne pour ce VPS.',
      nameRequired: 'Le nom du VPS est requis',
      nameDuplicate: 'Ce nom de VPS existe déjà',
      urlLabel: 'URL',
      urlDescription: 'Ex : https://notes.mondomaine.fr',
      urlRequired: "L'URL du VPS est requise",
      urlDuplicate: 'Cette URL de VPS existe déjà',
      apiKeyLabel: 'Clé API',
      apiKeyDescription: 'Clé utilisée pour authentifier les envois.',
      help: 'Les requêtes HTTP vers /api/upload utiliseront cette URL et cette clé.',
      actionsTitle: 'Actions',
      actionsDescription: 'Tester la connexion ou uploader vers ce VPS',
      uploadButton: 'Uploader vers ce VPS',
      cleanupRulesTitle: 'Règles de Nettoyage de Contenu',
      cleanupRulesDescription:
        'Règles appliquées pour nettoyer le contenu avant publication. Les dossiers peuvent ignorer certaines règles.',
      addCleanupRule: 'Ajouter une règle de nettoyage',
      deleteCleanupRule: 'Supprimer la règle',
      ruleNameLabel: 'Nom de la règle',
      rulePatternLabel: 'Motif (regex)',
      ruleReplacementLabel: 'Remplacement',
      ruleEnabledLabel: 'Activé',
      ruleEnabledTooltip: 'Activer ou désactiver cette règle',
      defaultRuleIndicator: 'Règle par défaut (lecture seule)',
      customRootIndexLabel: "Fichier d'index racine personnalisé",
      customRootIndexDescription:
        "Optionnel : Sélectionnez un fichier de votre coffre à utiliser comme page d'index racine (/) pour ce VPS.",
    },
    folders: {
      title: 'Dossiers a publier',
      addButton: 'Ajouter un dossier',
      deleteButton: 'Supprimer le dossier',
      deleteLastForbidden: 'Au moins un dossier est requis par VPS.',
      vaultLabel: 'Dossier du vault',
      vaultDescription: 'Ex : Blog, Notes/Docs, etc.',
      routeLabel: 'Route du site',
      routeDescription: 'Ex : /blog, /docs, etc.',
      sanitizationTitle: 'Règles de nettoyage',
      sanitizationHelp: 'Définissez des règles regex appliquées au contenu avant publication.',
      defaultSanitizationRuleBanner: 'Règle par défaut (non modifiable)',
      addSanitizationRule: 'Ajouter une règle',
      deleteSanitizationRule: 'Supprimer la règle',
      ruleNameLabel: 'Nom de la règle',
      rulePatternLabel: 'Motif (regex)',
      ruleReplacementLabel: 'Remplacement',
      ruleEnabledLabel: 'Activée',
      rulesHelp:
        'Les notes dont le frontmatter correspond aux règles ci-dessous ne seront pas publiées.',
      vpsLabel: 'VPS cible',
      vpsDescription: 'Choisissez la configuration VPS a utiliser pour ce dossier.',
      foldersLabel: 'Dossiers',
      ignoredCleanupRulesTitle: 'Règles de Nettoyage Ignorées',
      ignoredCleanupRulesDescription:
        'Sélectionnez les règles de nettoyage du VPS qui ne doivent PAS être appliquées à ce dossier',
      cleanupIgnoredTooltip: 'Ignorée par ce dossier',
      cleanupAppliedTooltip: 'Appliquée à ce dossier',
      customIndexLabel: "Fichier d'index personnalisé",
      customIndexDescription:
        "Optionnel : Sélectionnez un fichier de votre coffre à ajouter en début de page d'index générée pour ce dossier.",
      flattenTreeLabel: "Aplatir l'arborescence",
      flattenTreeDescription:
        'Si activé, toutes les notes dans les sous-dossiers sont publiées comme enfants directs de ce dossier, et les sous-dossiers sont cachés dans la navigation. URLs : routeBase/<slug> (pas de segments de sous-dossier). Attention : les notes avec le même nom dans différents sous-dossiers entreront en conflit.',
      additionalFilesLabel: 'Fichiers additionnels',
      additionalFilesDescription:
        'Fichiers publiés à la racine de la route de ce dossier, quelle que soit leur localisation réelle dans le coffre',
      additionalFilesEmpty: 'Aucun fichier additionnel',
      addAdditionalFileLabel: 'Ajouter un fichier à ce dossier',
      addAdditionalFileButton: '+ Ajouter un fichier',
      addAdditionalFilePlaceholder: 'Sélectionnez un fichier...',
      additionalFileDuplicate: 'Ce fichier est déjà dans la liste',
      // Enhanced UI translations
      searchPlaceholder: 'Rechercher des dossiers...',
      sortLabel: 'Tri',
      resetTooltip: 'Réinitialiser les filtres',
      noResults: 'Aucun résultat trouvé',
      resultCount: '{count} résultat{plural}',
      editButton: 'Éditer',
      closeEditor: "Fermer l'éditeur",
      editingLabel: 'Édition : {name}',
      emptyFolderLabel: '(Dossier vide #{index})',
      routePrefix: 'Route : ',
      flattenedIndicator: '📁 Aplati',
      customIndexIndicator: '📄 Index personnalisé',
      exceptionsIndicator: '🚫 {count} exception{plural}',
      warningFlattenTree:
        "Aplatir l'arborescence peut causer des conflits de slugs si plusieurs notes partagent le même nom de fichier. Assurez des noms uniques ou gérez les conflits manuellement.",
      advancedOptionsLabel: 'Options avancées',
      // Sort options
      sortFolderAsc: 'Tri : Dossier (A-Z)',
      sortFolderDesc: 'Tri : Dossier (Z-A)',
      sortRouteAsc: 'Tri : Route (A-Z)',
      sortRouteDesc: 'Tri : Route (Z-A)',
      sortCustomIndexDesc: 'Tri : Index personnalisé (Oui en premier)',
      sortFlattenedDesc: 'Tri : Aplati (Oui en premier)',
      sortExceptionsDesc: 'Tri : Exceptions (Plus en premier)',
    },
    routes: {
      searchLabel: 'Rechercher',
      searchPlaceholder: 'Segment, nom ou dossier',
      noResults: 'Aucune route ne correspond à cette recherche',
      collapseAll: 'Tout replier',
      expandAll: 'Tout déplier',
      sortAlphabeticallyLabel: 'Trier les routes racines par ordre alphabétique',
      sortAlphabeticallyDescription:
        'Affichage seulement. Les routes enfants gardent toujours l ordre que vous leur donnez.',
      rootRouteHint: 'racine du site',
      indicatorCustomIndex: 'Fichier d index personnalisé',
      indicatorAdditionalFiles: 'Fichiers supplémentaires',
      indicatorFlatten: 'Arborescence aplatie',
      unsavedBadge: 'Modifications non enregistrées',
      addRootRoute: 'Ajouter une route racine',
      addChildRoute: '+ Enfant',
      editRoute: 'Éditer',
      deleteRoute: 'Supprimer',
      deleteLastForbidden: 'Impossible de supprimer la dernière route racine',
      routeConfiguration: 'Configuration de la route',
      segmentLabel: 'Segment',
      segmentDescription:
        'Segment d\'URL pour cette route (ex: "blog", "docs"). Laisser vide pour la racine.',
      displayNameLabel: "Nom d'affichage",
      displayNameDescription:
        'Optionnel : Nom personnalisé pour la navigation et le fil d\'Ariane. Si non défini, le segment sera humanisé (ex: "api-docs" → "Api Docs").',
      displayNamePlaceholder: 'Déduit du segment si vide',
      cannotMoveParentToChild: 'Impossible de déplacer une route parente dans son propre enfant',
    },
    cleanupRules: {
      removeCodeBlocks: {
        name: 'Supprimer les blocs de code',
        description: 'Supprime tous les blocs de code (``` ou ~~~) du contenu avant publication',
      },
    },
    ignoreRules: {
      title: "Règles d'exclusion",
      description:
        'Les notes avec ces propriétés de frontmatter seront ignorées lors de la publication.',
      help: 'Vous pouvez définir des règles globales basées sur les propriétés et valeurs du frontmatter.',
      globalTitle: 'Règles globales (tous les VPS)',
      globalHelp: "Ces règles s'appliquent à toutes les configurations VPS.",
      perVpsTitle: 'Règles par VPS',
      perVpsHelp: "Définissez des règles d'exclusion spécifiques pour chaque VPS.",
      addButton: "Ajouter une règle d'exclusion",
      deleteButton: "Supprimer la règle d'exclusion",
      propertyLabel: 'Propriété du frontmatter',
      propertyDescription: 'Propriété à inspecter dans le frontmatter.',
      valueLabel: 'Valeur(s) à ignorer',
      valueDescription:
        'Liste de valeurs à ignorer pour cette propriété (séparées par des virgules).',
      modeValues: 'Ignorer des valeurs specifiques',
      modeBoolean: 'Ignorer si egal (true/false)',
      rulesLabel: "Règles d'Exclusion",
      frontmatterKeysLabel: 'Clés de frontmatter masquées',
      frontmatterKeysDescription:
        'Ces propriétés de frontmatter sont masquées dans la carte des propriétés publiée et dans les requêtes Dataview inline. Elles restent dans la note pour les alias, les tags, le SEO et le routage.',
      frontmatterKeysPlaceholder: 'ex: publish, draft, private',
      tagsLabel: 'Tags à exclure',
      tagsDescription: 'Ces tags seront retirés des notes avant publication.',
      tagsPlaceholder: 'ex: draft, private, internal',
    },
    testConnection: {
      label: 'Tester la connexion',
      notImplemented: "Test de connexion non implemente pour l'instant.",
      failed: 'Échec du test de connexion.',
      failedWithError: 'Échec du test de connexion : {error}',
      success: 'Test de connexion réussi.',
      invalidConfig: 'Configuration VPS invalide.',
      invalidJson: 'Réponse JSON invalide.',
      missingApiKey: 'Clé API manquante.',
      invalidUrl: 'URL invalide.',
      resultPrefix: 'Résultat du test de connexion : ',
      unexpectedResponsePrefix: 'Réponse inattendue du serveur : ',
    },
    vault: {
      title: 'Vault & assets',
      help: "Réglages globaux liés au vault : dossier d'assets et fallback.",
      assetsFolderLabel: "Dossier d'assets dans le vault",
      assetsFolderDescription:
        'Dossier dans le vault où les assets (images, fichiers) sont situés. Ex : Assets, Media, etc.',
      publicationReportFolderLabel: 'Dossier des rapports de publication',
      publicationReportFolderDescription:
        'Une note de rapport y est écrite après chaque publication. Vide : aucun rapport. Les notes de rapport ne sont jamais publiées.',
      previewBeforePublishingLabel: 'Prévisualiser avant de publier',
      previewBeforePublishingDescription:
        'Affiche les pages ajoutées et retirées et les propriétés visibles, puis demande confirmation. Nécessite un serveur à jour.',
      enableAssetsVaultFallbackLabel: 'Permettre le recours a la racine du vault',
      enableAssetsVaultFallbackDescription:
        "Si active, lorsqu'un asset n'est pas trouve dans le dossier specifie, le systeme le cherchera a la racine du vault et dans tous les dossiers.",
    },
    advanced: {
      title: 'Paramètres avancés',
      logLevelLabel: 'Niveau de log',
      logLevelDescription: 'De debug (verbeux) a warning (par defaut). Applique immediatement.',
      throttleMonitorLabel: 'Surveiller le ralentissement en arrière-plan',
      throttleMonitorDescription:
        'Pendant la publication, note les blocages de la fenêtre, surtout en arrière-plan, et ajoute un bilan au résultat. Pour voir les changements de visibilité et de focus, passez le niveau de log sur debug et affichez les messages détaillés de la console.',
      logLevelDebug: 'Debug (tres verbeux)',
      logLevelInfo: 'Info',
      logLevelWarn: 'Warning (défaut)',
      logLevelError: 'Error uniquement',
      calloutStylesLabel: 'Snippets CSS callouts',
      calloutStylesDescription:
        'Sélectionnez les snippets du dossier de snippets de votre coffre à envoyer au serveur. Ils seront analysés pour extraire les couleurs et icônes des callouts.',
      calloutStylesEmpty: 'Aucun fichier CSS trouvé dans le dossier de snippets.',
      calloutStylesRefresh: 'Actualiser',
      cleanup: {
        title: 'Nettoyage du VPS',
        description:
          'Supprime tout le contenu publié et les assets du VPS cible. Opération irréversible.',
        button: 'Nettoyer le VPS',
        targetLabel: 'VPS cible',
        confirmTitle: 'Confirmer le nettoyage',
        confirmDescription:
          'Cette action va supprimer definitivement toutes les pages, manifests, index de recherche et assets stockes sur ce VPS. Les visiteurs verront un site vide tant que vous ne republiez pas. Action irreversible.',
        confirmCta: 'Je comprends, continuer',
        secondTitle: 'Validation finale',
        secondDescription:
          'Saisissez le nom du VPS "{name}" exactement (respect de la casse). Le copier/coller est desactive pour forcer la saisie manuelle.',
        secondPlaceholder: 'Nom exact du VPS',
        secondCta: 'Confirmer le nettoyage',
        cancel: 'Annuler',
        nameMismatch: 'La saisie ne correspond pas au nom du VPS cible.',
        missingVps: 'Aucun VPS configure pour lancer un nettoyage.',
        missingName: 'Veuillez definir un nom pour ce VPS avant de lancer le nettoyage.',
        success: 'Contenus et assets supprimes du VPS.',
        error: 'Echec du nettoyage du VPS.',
      },
    },
  },
  help: {
    title: 'Aide & Documentation',
    tocLabel: 'Aller à : ',
    introduction:
      'Ce plugin permet de publier le contenu de votre coffre Obsidian vers un VPS auto-hébergé. Voici les fonctionnalités principales et syntaxes supportées.',
    sections: {
      publishing: {
        title: 'Contrôle de Publication',
        content:
          "Par défaut, toutes les notes des dossiers configurés sont publiées sauf si elles correspondent aux règles d'exclusion.\n\nVous pouvez contrôler la publication avec des propriétés frontmatter ou des marqueurs inline.",
        examples: [
          {
            code: '---\npublish: false\n---',
            description: 'Exclut cette note de la publication',
          },
          {
            code: '---\ndraft: true\n---',
            description: 'Marque la note comme brouillon (exclue si règle draft configurée)',
          },
        ],
      },
      noPublishing: {
        title: 'Exclusion de Sections avec ^no-publishing',
        content:
          "Vous pouvez exclure des sections spécifiques de la publication avec le marqueur ^no-publishing.\n\nQuand une ligne contient ^no-publishing, le plugin supprime le contenu jusqu'au délimiteur précédent :\n1. Ligne horizontale (---, ***, ___) si présente (priorité maximale)\n2. En-tête précédent (ATX avec # ou Setext souligné) si pas de ligne horizontale\n3. Début du document si aucun délimiteur trouvé\n\nLe marqueur est ignoré dans les blocs de code fencés et les blocs de code indentés. Les lignes vides en tête et en fin sont supprimées après nettoyage.",
        examples: [
          {
            code: '## En-tête Public\nContenu public\n\n---\n\nContenu privé\n^no-publishing\n\n## Section Suivante',
            description:
              "Seul le contenu entre --- et le marqueur est supprimé. L'en-tête est conservé.",
          },
          {
            code: '## En-tête Privé\nContenu privé\n^no-publishing\n\n## Section Publique',
            description: "L'en-tête ET le contenu sont supprimés (pas de ligne horizontale).",
          },
          {
            code: '^no-publishing\n\n## Premier En-tête\nContenu public',
            description: 'Marqueur au début : seul le marqueur est supprimé.',
          },
          {
            code: '## En-tête Privé\n^no-publishing\n\n## En-tête Public',
            description: "En-tête au début : l'en-tête privé et le marqueur sont supprimés.",
          },
        ],
      },
      frontmatter: {
        title: 'Propriétés Frontmatter',
        content:
          "Les propriétés frontmatter contrôlent le comportement des notes et peuvent être utilisées pour le filtrage.\n\nVous pouvez configurer quelles propriétés exclure ou utiliser comme règles d'ignorance dans les paramètres.",
        examples: [
          {
            code: '---\ntitle: Ma Note\ntags: [blog, tech]\npublish: true\n---',
            description: 'Frontmatter standard avec titre, tags et flag de publication',
          },
          {
            code: '---\ntype: Dashboard\n---',
            description: 'Les notes avec type: Dashboard sont exclues par défaut',
          },
        ],
      },
      wikilinks: {
        title: 'Wikilinks & Liens Internes',
        content:
          'Le plugin résout automatiquement les wikilinks Obsidian en URLs appropriées.\n\nFormats supportés : [[Note]], [[Note|Texte Affiché]], [[Note#En-tête]], [[Dossier/Note]]',
        examples: [
          {
            code: 'Voir [[Autre Note]] pour plus de détails.',
            description: 'Wikilink simple → converti en lien approprié',
          },
          {
            code: 'Consultez [[Concepts Profonds#Section|cette section]]',
            description: 'Wikilink avec en-tête et texte personnalisé',
          },
        ],
      },
      assets: {
        title: 'Assets & Images',
        content:
          'Les images et pièces jointes sont automatiquement détectées et envoyées.\n\nSupporté : ![[image.png]], ![alt](chemin/image.jpg), PDFs embarqués, etc.\n\nLe dossier assets peut être configuré dans les paramètres.',
        examples: [
          {
            code: '![[capture.png]]',
            description: "Embed d'image style Obsidian",
          },
          {
            code: '![diagramme](assets/diagramme.svg)',
            description: 'Image style Markdown avec chemin',
          },
        ],
      },
      dataview: {
        title: 'Support Dataview',
        content:
          "Les requêtes Dataview sont exécutées et rendues en HTML avant publication.\n\nSupporté : requêtes inline (=this.property), blocs dataview, dataviewjs, et vues personnalisées (dv.view()).\n\nValeur d'une requête =this.property : les éléments d'une liste sont séparés par une virgule suivie d'une espace, un objet imbriqué est affiché en JSON. join(this.property, sép) suit les mêmes règles pour chaque élément. Les clés de frontmatter listées dans les réglages sont masquées dans la carte des propriétés publiée et dans les requêtes inline : une requête qui en vise une ne rend rien, et un objet affiché est rendu sans ces clés. Les clés restent dans la note, donc les alias, les tags, le SEO et le routage continuent de fonctionner.",
        examples: [
          {
            code: '`= this.title`',
            description: 'Requête dataview inline',
          },
          {
            code: '```dataview\nLIST FROM #tag\n```',
            description: 'Bloc de requête dataview',
          },
          {
            code: '```dataviewjs\nawait dv.view("ma-vue", {param: "valeur"})\n```',
            description: 'Vue personnalisée DataviewJS',
          },
        ],
      },
      math: {
        title: 'Maths & LaTeX',
        content:
          "Les expressions mathématiques sont rendues côté serveur avec KaTeX avant publication.\n\nSupporté au minimum : les blocs `$$ ... $$`. Le mode inline `$...$` est aussi pris en charge lorsqu'il est utilisé dans du texte normal.\n\nLe site publié ne fait qu'injecter le HTML généré, ce qui reste compatible avec SSR et hydratation.",
        examples: [
          {
            code: '$$\n\\textnormal{DD psionique} = 8 + \\textnormal{bonus de maîtrise} + \\textnormal{modificateur de caractéristique}\n$$',
            description: 'Formule affichée en bloc et rendue en KaTeX avant upload',
          },
          {
            code: 'Énergie : $E = mc^2$',
            description: 'Math inline rendue dans le paragraphe courant',
          },
        ],
      },
      leaflet: {
        title: 'Cartes Leaflet',
        content:
          'Les blocs de code Leaflet sont détectés et préservés pour le rendu côté client.\n\nLes cartes seront interactives sur le site publié.\n\nLa propriété `id` est obligatoire. Les lignes commençant par `#` sont traitées comme des commentaires.\n\nPropriétés supportées : `id`, `lat`, `long` (ou `lon`), `defaultZoom`, `minZoom`, `maxZoom`, `zoomDelta`, `height`, `width`, `darkMode`, `noScrollZoom`, `lock`, `marker`, `image`, `tileServer`, `unit`, `scale`.\n\nLes marqueurs acceptent la syntaxe de liste YAML : `marker: - [type, lat, long, [[Lien]]]`.',
        examples: [
          {
            code: '```leaflet\nid: carte-1\nlat: 48.8566\nlong: 2.3522\ndefaultZoom: 13\nmarker: default, 48.8566, 2.3522, [[Paris]]\n```',
            description: 'Carte avec un marqueur lié à une page',
          },
          {
            code: '```leaflet\nid: carte-fantasy\nimage: [[carte-monde.png]]\nscale: 1000\ndarkMode: true\n```',
            description: 'Carte avec image overlay (carte fantasy/personnalisée)',
          },
        ],
      },
      bases: {
        title: 'Bases Obsidian',
        content:
          'Un fichier .base listé sur la page Connexion d’un VPS est publié en page, avec un tableau par vue table. Il doit être dans un dossier publié. Demande Obsidian 1.16.2 ou plus récent, le module principal Bases et le réglage « Publier les bases ».\n\nLes lignes et les liens des notes non publiées sont retirés, comme les propriétés et les tags exclus.\n\nAttention : une formule qui lit une autre note ou une propriété exclue peut quand même faire sortir une valeur.',
        examples: [
          {
            code: 'filters:\n  and:\n    - type == "livre"\nviews:\n  - type: table\n    name: Livres\n    order:\n      - file.name\n      - auteur',
            description: 'Chaque vue table devient un tableau de la page',
          },
        ],
      },
      markdown: {
        title: 'Rendu Markdown',
        content: `Les fonctionnalités avancées de Markdown sont pleinement supportées :\n\n• Wikilinks vers des headings : [[#Titre]] ou [[Page#Section]]\n• Wikilinks vers des block IDs : [[#^block-id]] ou [[Page#^block-id]]\n• Notes de bas de page avec IDs CSS-safe : [^1]\n• Filtrage des tags : Les tags inline configurés dans Paramètres > Règles d'Ignorance > Tags sont automatiquement supprimés du HTML rendu (titres, blockquotes, paragraphes, etc.)\n\nLes block IDs deviennent des ancres HTML et restent invisibles dans le rendu. Le marqueur réservé ^no-publishing est exclu de cette navigation.\n\nToutes ces fonctionnalités fonctionnent de manière transparente avec la syntaxe Obsidian.`,
        examples: [
          {
            code: '[[#Introduction]] ou [[Page#Section]]\n[[#^37066d]] ou [[Page#^quote-block]]',
            description:
              'Lien vers un titre ou un block ID dans la page actuelle ou une autre page',
          },
          {
            code: 'Texte avec note[^1]\n\n[^1]: Contenu de la note',
            description: 'Les notes de bas de page sont rendues avec des IDs CSS appropriés',
          },
          {
            code: '# Titre #todo\n> #note Texte de citation',
            description: `Les tags listés dans Paramètres > Règles d'Ignorance sont supprimés (ex : #todo, #note)`,
          },
        ],
      },
    },
    footer: {
      docsText: 'Pour la documentation complète, visitez :',
      docsLinkText: 'Dépôt GitHub',
      docsLink: 'https://github.com/JoRouquette/obsidian-vps-publish',
    },
    closeButton: 'Fermer',
    settingsButtonLabel: 'Aide & Documentation',
    settingsButtonDescription: "Ouvrir la fenêtre d'aide avec exemples de syntaxe et documentation",
  },
  notice: {
    noFoldersConfigured: 'Aucun dossier configuré pour la publication.',
    noPublishableNotes: 'Aucune note publiable à envoyer.',
    reportNoteFailed: 'La note de rapport de publication n’a pas pu être écrite.',
    publishing: 'Publication vers le VPS',
    publishingCompleted: '✅ {label} terminé en {duration}',
    publishingFailed: 'Échec de la publication',
    publishingFailedWithError:
      '❌ Échec de la publication : {error}\n\nConsultez la console pour plus de détails.',
    publishingCancelled: "Publication annulée par l'utilisateur.",
    publicationAlreadyRunning: 'Une publication est déjà en cours.',
    analyzingVault: '🔍 Analyse des notes du vault...',
    uploadingNotesBatches: '📤 Envoi des notes en {count} lot{plural}...',
    uploadingAssetsBatches: '📤 Envoi des ressources en {count} lot{plural}...',
    missingAssets:
      '⚠️ {count} ressource(s) introuvable(s) dans le vault.\nVérifiez que votre dossier de ressources "{assetsFolder}" est correct, ou activez "Recours au vault" dans les paramètres.',
    dataviewNotDetected:
      '⚠️ Plugin Dataview non détecté. Les blocs Dataview apparaîtront comme erreurs sur le site.',
    completedIn: 'terminé en',
    debugModeHint:
      '\n\n💡 Activez le mode debug pour voir les métriques de performance détaillées.',
    keepFocusWarning:
      "⚠️ Gardez cette fenêtre au premier plan pendant la publication pour éviter les ralentissements. Changer d'onglet ou minimiser peut ralentir le processus.",
    settingsMigrated:
      'Votre configuration VPS a été migrée vers le nouveau modèle par routes (changement incompatible).',
    settingsMigrationWarnings:
      'La migration vers le modèle par routes a signalé des problèmes. Vérifiez vos routes et consultez la console pour le détail.',
  },
  publishResult: {
    published: 'Publié',
    publishedWithIssues: 'Publié avec {count} problème(s)',
    failed: 'Échec de la publication',
    notesSent: 'Notes envoyées',
    notesDeleted: 'Notes supprimées',
    attachments: 'Fichiers joints publiés',
    diagnostics: 'Détails de performance',
    extensionMismatch:
      'Non publié : le contenu est un fichier .{extension}. Renommez-le en .{extension} et mettez les liens à jour.',
    missing: 'Introuvable. Vérifiez le lien dans {note} et le réglage du dossier de ressources.',
    failedHint: 'Ouvrez la console développeur pour le détail.',
    rejected: 'Non publié : {detail}. Republiez une fois la cause corrigée.',
    base: 'Base retirée du site : {reason}',
    close: 'Fermer',
  },
  publishingStats: {
    summary: '📊 Résumé de la publication',
    separator: '─────────────────────',
    contentPublished: '📝 Contenu publié :',
    notes: 'Notes : {count}',
    errors: 'Erreurs : {count}',
    assets: 'Ressources : {count}',
    assetErrors: 'Erreurs de ressources : {count}',
    notesPublished: '✅ {count} notes publiées',
    notesIgnored: 'ℹ️ {count} notes exclues par les règles',
    completedInSeconds: 'Terminé en {seconds}s',
    completedInMinutes: 'Terminé en {minutes}m {seconds}s',
    notesBatch: 'Lot de notes {current}/{total}',
    assetsBatch: 'Lot de ressources {current}/{total}',
  },
  common: {
    ok: 'OK',
    cancel: 'Annuler',
    yes: 'Oui',
    no: 'Non',
    continue: 'Continuer',
    confirm: 'Confirmer',
    delete: 'Supprimer',
    add: 'Ajouter',
    enabled: 'Activé',
    disabled: 'Désactivé',
    initializing: 'Initialisation...',
    processing: 'Traitement...',
    vpsNumberFallback: 'VPS n°{number}',
    save: 'Sauvegarder',
    saved: 'Sauvegardé',
    cancelled: 'Annulé',
  },
  placeholders: {
    selectVps: 'Sélectionnez un VPS cible...',
    vpsName: 'VPS',
    vpsUrl: 'https://...',
    apiKey: '********',
    vaultFolder: 'Blog',
    routePath: '/blog',
    assetsFolder: 'assets',
    regexPattern: 'ex: ```[\\s\\S]*?```',
    customIndexFile: 'dossier/index-personnalise.md',
    frontmatterProperty: 'ex: publish, draft, private',
    tagsList: 'ex: draft, private, internal',
    enterVpsName: 'Nom exact du VPS',
    calloutStylesPaths: 'snippets/callouts.css',
  },
  publicationPreview: {
    title: 'Publier ces changements ?',
    summary:
      'Pages ajoutées : {added}, renvoyées : {modified}, retirées : {removed}. Publiées avant : {total}.',
    added: 'Notes ajoutées',
    removed: 'Pages retirées',
    properties: 'Propriétés visibles sur le site, parmi les notes envoyées',
    noProperties: 'Aucune propriété des notes envoyées n’est visible sur le site.',
    confirmButton: 'Publier',
    cancelButton: 'Annuler',
  },
  publicationReportNote: {
    intro: 'Rapport de publication pour {vps}.',
    succeeded: 'La publication a réussi.',
    failed: 'La publication a échoué.',
    errors: 'Erreurs',
    brokenLinks: 'Liens cassés, sur les pages envoyées',
    missingAssets: 'Fichiers introuvables dans le vault',
    ignoredNotes: 'Notes non publiées',
    bases: 'Bases retirées du site',
    baseWarnings: 'Avertissements sur les bases',
    baseReasons: {
      'not-published-folder': 'elle n’est pas dans un dossier publié.',
      missing: 'le fichier est introuvable. Vérifiez la liste des bases.',
      read: 'elle n’a pas pu être lue.',
      format: 'son format n’est pas reconnu.',
      'no-table-view': 'elle n’a aucune vue table.',
      'bases-disabled': 'activez le module principal Bases, puis redémarrez Obsidian.',
      version: 'Obsidian 1.16.2 ou plus récent est requis.',
      'cache-incomplete': 'Obsidian n’avait pas fini d’indexer le coffre.',
      'vault-moving': 'le coffre changeait pendant la lecture.',
      timeout: 'Obsidian n’a rendu aucun résultat à temps.',
      'route-taken': 'une autre page a déjà son adresse. Renommez le fichier.',
    },
    baseWarningReasons: {
      'error-value': 'une formule échoue sur certaines lignes : leurs cellules sont vides.',
      'view-skipped': 'seules les vues table sont publiées.',
      'newer-version':
        'cette version d’Obsidian n’est pas vérifiée : contrôlez les lignes de la page.',
    },
    warnings: 'Avertissements du serveur',
    timings: 'Temps par phase côté serveur',
  },
  massDelete: {
    title: 'Retirer une grande partie du site ?',
    description:
      'Cette publication retirerait de nombreuses pages publiées. Rien n’a encore été publié.',
    detail: 'Pages retirées : {removed} sur {total} publiées.',
    emptyVault: 'La liste des notes publiables du coffre est vide : vérifiez vos dossiers.',
    confirmButton: 'Publier et retirer',
    cancelButton: 'Annuler',
  },
  sessionErrors: {
    startFailed: 'Échec du démarrage de la session',
    pluginOutdated:
      'Le serveur n’accepte plus cette version du plugin. Mettez le plugin à jour, puis republiez.',
    previewFailed:
      'La prévisualisation a échoué. Rien n’a été publié. Mettez le serveur à jour, ou désactivez la prévisualisation.',
    startFailedHint: "Vérifiez l'URL du VPS et assurez-vous que le serveur fonctionne.",
    uploadNotesFailed: "Échec de l'envoi des notes",
    uploadNotesFailedHint: 'Le serveur a refusé les notes. Vérifiez votre clé API.',
    uploadAssetsFailed: "Échec de l'envoi des ressources",
    uploadAssetsFailedHint: 'Certains fichiers sont peut-être trop volumineux. Consultez les logs.',
    finishFailed: 'Échec de la finalisation',
    finishFailedHint: "Le serveur n'a pas pu terminer. Réessayez ou vérifiez son état.",
    staleBaseRevision: 'Le site a été publié entre-temps : publiez à nouveau.',
    abortFailed: "Échec de l'annulation de la session",
    cleanupFailed: 'Échec du nettoyage du VPS',
    missingApiKey: 'Clé API manquante',
    missingApiKeyHint: 'Ajoutez votre clé API dans Paramètres → Configuration VPS.',
    invalidUrl: 'URL du VPS invalide',
    invalidUrlHint: "Vérifiez le format de l'URL (ex: https://notes.example.com).",
    missingVpsConfig: 'Aucun VPS configuré',
    missingVpsName: 'Un nom de VPS est requis',
    confirmationMismatch: 'Le nom de confirmation ne correspond pas',
    networkError: 'Connexion réseau impossible',
    networkErrorHint: 'Vérifiez votre connexion internet et les paramètres de pare-feu.',
    timeoutError: "Délai d'attente dépassé",
    timeoutErrorHint: 'Le serveur a mis trop de temps à répondre. Réessayez plus tard.',
  },
  confirmation: {
    title: 'Confirmer la publication',
    vpsLabel: 'Cible',
    notesLabel: 'Notes',
    assetsLabel: 'Ressources',
    estimatedHint: 'Les nombres sont estimés. Le total réel peut varier après analyse.',
    deduplicationLabel: 'Activer la déduplication',
    deduplicationDescription:
      'Décochez pour republier et écraser toutes les notes et ressources prévues.',
    publishButton: 'Publier',
    cancelButton: 'Annuler',
  },
  routesKeyboard: {
    moveUp: 'Monter',
    moveDown: 'Descendre',
  },
};
