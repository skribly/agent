/*
 * Tests of the shape of a command and a question that may leave the computer: known programs, subcommands and option
 * names stay, and every value, however it is given, becomes an ellipsis. No credential of these commands may come out;
 * the credential is put together when the test runs.
 */
import { describe, expect, it } from 'vitest'
import { commandShape, questionShape } from '../src/shared/command-shape'

const SECRET = ['hunter', 2, 'long', 'pass'].join('')

describe('the shape of a command', () => {
  it('keeps known programs, subcommands and options', () => {
    for (const command of [
      'npm test',
      'npm run lint -- --fix',
      'git status --short | wc -l',
      'npm run test:unit && git diff --stat 2>&1',
      'docker compose up -d',
      'rm -rf …'
    ])
      expect(commandShape(command)).toBe(command)
    expect(commandShape('/usr/bin/git commit -m "a message"')).toBe('git commit -m …')
    expect(commandShape('cd /Users/ann/client && npm test')).toBe('cd … && npm test')
    expect(commandShape('sudo npm install left-pad')).toBe('sudo npm install …')
    expect(commandShape('npm test\n-- --run src/a.test.ts')).toBe('npm test\n-- --run …')
  })

  it.each([
    [`mysql -u root -p${SECRET} shop`, 'mysql -u …'],
    [`mysql -p ${SECRET}`, 'mysql -p …'],
    [`mysql --password=${SECRET}`, 'mysql --password=…'],
    [`mysql --password ${SECRET}`, 'mysql --password …'],
    [`curl -u admin:${SECRET} https://example.test`, 'curl -u …'],
    [`curl -uadmin:${SECRET} -s`, 'curl … -s'],
    [`curl https://admin:${SECRET}@example.test/a`, 'curl …'],
    [`curl -H "X-Auth: ${SECRET}" -d '{"p":"${SECRET}"}'`, 'curl -H … -d …'],
    [`sshpass -p ${SECRET} ssh host`, '… -p …'],
    [`DB_PASS=${SECRET} npm test`, '… npm test'],
    [`env PGPASSWORD='${SECRET}' psql -h db`, 'env … psql -h …'],
    [`export TOKEN=${SECRET}; git push origin`, 'export …; git push …'],
    [`git clone https://x:${SECRET}@git.example.test/a.git`, 'git clone …'],
    [`git -c http.extraHeader="${SECRET}" fetch`, 'git -c …'],
    [`echo ${SECRET} | docker login -u ann --password-stdin`, 'echo … | docker login -u … --password-stdin'],
    [`echo $(printf ${SECRET}) \`${SECRET}\` > /tmp/${SECRET}`, 'echo … (printf …) … > …'],
    [`cat <<EOF\n${SECRET}\nEOF`, 'cat << …\n…'],
    [`echo "${SECRET}`, 'echo …'],
    [`echo '${SECRET}\nnpm test`, 'echo …'],
    [`${SECRET}`, '…'],
    [`git ${SECRET} status`, 'git …'],
    [`npm run ${SECRET}:test`, 'npm run …'],
    [`npm --${SECRET}`, 'npm …']
  ])('sends no value of %s', (command, shape) => {
    expect(commandShape(command)).toBe(shape)
    expect(shape).not.toContain(SECRET)
  })

  it('joins rows that say nothing and reads a long input quickly', () => {
    expect(commandShape('one two\nthree\nfour')).toBe('…')
    const started = performance.now()
    commandShape(`echo ${'\\"'.repeat(20_000)}'`)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('the shape of a question', () => {
  it('keeps the words of the prompts and drops names, commands and values', () => {
    for (const question of [
      'Do you want to proceed?',
      'Run shell command?',
      'Would you like to make the following edits?'
    ])
      expect(questionShape(question)).toBe(question)
    expect(questionShape('Do you want to make this edit to list.ts?')).toBe('Do you want to make this edit to …?')
    expect(questionShape("Allow execution of: 'git status'?")).toBe('Allow execution of: …?')
    expect(questionShape(`Allow execution of: 'mysql -p${SECRET} run'?`)).toBe('Allow execution of: …?')
    expect(questionShape(`Allow mysql -p${SECRET} ${SECRET}?`)).toBe('Allow …?')
    expect(questionShape(SECRET)).toBe('…')
  })
})
