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
};

/** The shape every language must match. */
export type Messages = typeof en;
