/*
 * The address of the Skribly Agent topic in the help centre, help.skribly.pl. The help centre is written in Polish and
 * in English, so every other language of the interface gets the English page.
 */
const HELP_CENTRE = 'https://help.skribly.pl'

export const helpCentreUrl = (language: string): string =>
  language === 'pl' ? `${HELP_CENTRE}/pl/tematy/agent/` : `${HELP_CENTRE}/topics/agent/`
