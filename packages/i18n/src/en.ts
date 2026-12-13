export const en = {
  language: { name: 'English', choose: 'Choose your language' },
  common: { continue: 'Continue', back: 'Back', tryAgain: 'Try again' },
  welcome: {
    title: 'Welcome',
    intro: 'Put your phone on the dock and Do Not Disturb turns on.',
  },
  home: { title: 'Home', today: 'Today', thisWeek: 'This week', empty: 'Your sessions will show here.' },
  tabs: { home: 'Home', history: 'History', dock: 'Dock', settings: 'Settings' },
  dnd: { name: 'Do Not Disturb' },
  web: {
    tagline: 'A phone dock that helps you focus.',
    comingSoon: 'More here soon.',
    switchLanguage: 'Cymraeg',
    iphoneTitle: 'Using ffocws with an iPhone',
    iphoneIntro: 'On iPhone, ffocws works through a Shortcut instead of an app. Add it, then the dock can turn on a Focus when your phone is placed on it.',
    iphoneDownload: 'Add the Shortcut',
    iphoneNotReady: 'The Shortcut is not ready yet.',
  },
  android: {
    dndAccessNeeded: 'ffocws needs Do Not Disturb access to turn it on for you.',
    grantAccess: 'Allow access',
    dndOn: 'On',
    dndOff: 'Off',
    dndTurnOn: 'Turn on',
    dndTurnOff: 'Turn off',
    findDock: 'Find your dock',
    scanning: 'Looking for your dock',
    wirelessCharging: 'Charging on the dock',
    notCharging: 'Not on the dock',
    changeLanguage: 'Change language',
  },
  /** Server-only (API emails); not copied into the Android strings. {minutes} is filled in. */
  email: {
    signIn: {
      subject: 'Your ffocws sign-in link',
      heading: 'Sign in to ffocws',
      body: 'Use this link to sign in. It works once and expires in {minutes} minutes.',
      button: 'Sign in',
    },
    welcome: {
      subject: 'Welcome to ffocws',
      heading: 'Welcome to ffocws',
      body: 'Use this link to finish creating your account. It works once and expires in {minutes} minutes.',
      button: 'Create my account',
    },
    passwordReset: {
      subject: 'Reset your ffocws password',
      heading: 'Reset your password',
      body: 'Use this link to choose a new password. It works once and expires in {minutes} minutes.',
      button: 'Choose a new password',
    },
    linkFallback: "If the button doesn't work, copy this link into your browser:",
    ignore: "If you didn't ask for this, you can ignore this email.",
    footer: 'ffocws · A phone dock that helps you focus.',
  },
};

/** The shape every language must match. */
export type Messages = typeof en;
