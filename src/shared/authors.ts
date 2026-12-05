/*
 * The five authors of Skribly Agent, in the order the project shows them everywhere: the About and authors section
 * of Settings, the authors table of README.md and AUTHORS.md (test/authors.test.ts keeps both files in step with
 * this list). A slug names the photo, src/renderer/src/assets/authors/<slug>.webp, a small copy of the picture on
 * skribly.pl/img/authors, bundled so the app shows it without the network. A role is a job title and stays in
 * English in every language. The profile is a LinkedIn page, or a portfolio for an author without one.
 */

export interface AuthorProfile {
  kind: 'LinkedIn' | 'Portfolio'
  url: string
}

export interface Author {
  slug: string
  name: string
  role: string
  github: string
  profile: AuthorProfile
}

export const AUTHORS: readonly Author[] = [
  {
    slug: 'dawid-olko',
    name: 'Dawid Olko',
    role: 'Fullstack / AI Developer',
    github: 'https://github.com/dawidolko',
    profile: { kind: 'LinkedIn', url: 'https://www.linkedin.com/in/dawidolko/' }
  },
  {
    slug: 'piotr-smola',
    name: 'Piotr Smoła',
    role: 'Frontend Developer / Fullstack',
    github: 'https://github.com/PiotrSmola',
    profile: { kind: 'LinkedIn', url: 'https://www.linkedin.com/in/piotr-smo%C5%82a-181aab344/' }
  },
  {
    slug: 'konrad-pluta',
    name: 'Konrad Pluta',
    role: 'AI Developer',
    github: 'https://github.com/g00staw',
    profile: { kind: 'LinkedIn', url: 'https://www.linkedin.com/in/konrad-k-pluta/' }
  },
  {
    slug: 'michal-pilecki',
    name: 'Michał Pilecki',
    role: 'AI Developer',
    github: 'https://github.com/Prawy126',
    profile: { kind: 'LinkedIn', url: 'https://www.linkedin.com/in/micha%C5%82-pilecki-09b6a2337/' }
  },
  {
    slug: 'mateusz-olko',
    name: 'Mateusz Olko',
    role: 'AI Developer',
    github: 'https://github.com/OlkoMateusz',
    profile: { kind: 'Portfolio', url: 'https://olkomateusz.github.io/portfolio/' }
  }
]

export const AUTHOR_PHOTO_BASE = 'https://skribly.pl/img/authors'

export const authorPhotoUrl = (author: Author): string => `${AUTHOR_PHOTO_BASE}/${author.slug}.webp`

export const authorNames = (authors: readonly Author[] = AUTHORS): string => {
  const names = authors.map((a) => a.name)
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

export const readmeAuthorCell = (author: Author): string =>
  `<td align="center" width="20%"><img src="${authorPhotoUrl(author)}" width="96" alt="${author.name}"><br><b>${author.name}</b><br>${author.role}<br><a href="${author.github}">GitHub</a> · <a href="${author.profile.url}">${author.profile.kind}</a></td>`

export const authorsMarkdownRow = (author: Author): string =>
  `| ${author.name} | ${author.role} | [GitHub](${author.github}) · [${author.profile.kind}](${author.profile.url}) |`
