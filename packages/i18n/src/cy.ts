import type { Messages } from './en.ts';

// All Welsh copy needs checking by a fluent speaker before release.
// Rules: informal "ti"; Do Not Disturb is "Peidiwch ag Aflonyddu".
export const cy: Messages = {
  language: { name: 'Cymraeg', choose: 'Dewis dy iaith' },
  common: { continue: 'Parhau', back: 'Yn ôl', tryAgain: 'Rhoi cynnig arall' },
  welcome: {
    title: 'Croeso',
    intro: 'Rho dy ffôn ar y doc ac mae Peidiwch ag Aflonyddu yn troi ymlaen.',
  },
  home: { title: 'Hafan', today: 'Heddiw', thisWeek: "Yr wythnos hon", empty: "Bydd dy sesiynau'n ymddangos yma." },
  tabs: { home: 'Hafan', history: 'Hanes', dock: 'Doc', settings: 'Gosodiadau' },
  dnd: { name: 'Peidiwch ag Aflonyddu' },
  web: {
    tagline: "Doc ffôn sy'n dy helpu i ffocysu.",
    comingSoon: 'Mwy yma cyn bo hir.',
    switchLanguage: 'English',
    iphoneTitle: 'Defnyddio ffocws gydag iPhone',
    iphoneIntro: "Ar iPhone, mae ffocws yn gweithio drwy Lwybr Byr yn lle ap. Ychwanega fe, ac wedyn gall y doc droi Ffocws ymlaen pan fyddi di'n rhoi dy ffôn arno.",
    iphoneDownload: "Ychwanegu'r Llwybr Byr",
    iphoneNotReady: "Dydy'r Llwybr Byr ddim yn barod eto.",
  },
  android: {
    dndAccessNeeded: 'Mae ffocws angen mynediad at Peidiwch ag Aflonyddu i’w droi ymlaen i ti.',
    grantAccess: 'Caniatáu mynediad',
    dndOn: 'Ymlaen',
    dndOff: 'I ffwrdd',
    dndTurnOn: 'Troi ymlaen',
    dndTurnOff: 'Troi i ffwrdd',
    findDock: "Dod o hyd i'r doc",
    scanning: "Chwilio am dy doc",
    wirelessCharging: "Yn gwefru ar y doc",
    notCharging: 'Ddim ar y doc',
    changeLanguage: 'Newid iaith',
  },
  email: {
    signIn: {
      subject: 'Dy ddolen mewngofnodi ffocws',
      heading: 'Mewngofnodi i ffocws',
      body: "Defnyddia'r ddolen hon i fewngofnodi. Mae'n gweithio unwaith ac yn dod i ben mewn {minutes} munud.",
      button: 'Mewngofnodi',
    },
    welcome: {
      subject: 'Croeso i ffocws',
      heading: 'Croeso i ffocws',
      body: "Defnyddia'r ddolen hon i orffen creu dy gyfrif. Mae'n gweithio unwaith ac yn dod i ben mewn {minutes} munud.",
      button: 'Creu fy nghyfrif',
    },
    passwordReset: {
      subject: 'Ailosod dy gyfrinair ffocws',
      heading: 'Ailosod dy gyfrinair',
      body: "Defnyddia'r ddolen hon i ddewis cyfrinair newydd. Mae'n gweithio unwaith ac yn dod i ben mewn {minutes} munud.",
      button: 'Dewis cyfrinair newydd',
    },
    linkFallback: "Os nad yw'r botwm yn gweithio, copïa'r ddolen hon i dy borwr:",
    ignore: "Os nad ti ofynnodd am hyn, does dim angen gwneud dim byd.",
    footer: "ffocws · Doc ffôn sy'n dy helpu i ffocysu.",
  },
};
