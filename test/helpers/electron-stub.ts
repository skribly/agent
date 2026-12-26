/*
 * What `electron` means in a unit test that does not replace it itself (the alias in vitest.config.ts). The npm package
 * downloads the Electron binary when it is first loaded and no binary is there, so on a clean machine several test
 * workers unpacked it over each other while another test read it. It is a file of its own because a test that calls
 * vi.mock('electron', () => import('./helpers/electron')) replaces this file, and could not import it at the same time.
 */
export * from './electron'
