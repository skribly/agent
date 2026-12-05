/*
 * The sample plugin of the extension API tests: a status item that reads the days left from its own data file and
 * says them in the person's language, a command that writes the time of the last refresh, asks a declared host and
 * runs git, a hook on finished tasks that logs the task, and one undeclared command the app must not take.
 */
export default {
  activate(context) {
    return {
      commands: {
        'sprint.refresh': async () => {
          await context.files.write('data/refreshed.txt', 'now')
          const answer = await context.net.fetch('https://api.example.com/sprint')
          const git = await context.programs.run('git', ['--version'])
          return { status: answer.status, git: git.stdout }
        },
        'sprint.secret': async () => context.files.read('../../outside.txt')
      },
      taskHooks: {
        done: (task) => context.log('info', `done ${task.title}`)
      },
      statusItems: {
        'sprint.days': async () => {
          const sprint = JSON.parse(await context.files.read('data/sprint.json'))
          return context.t('sprint.days', { days: sprint.days })
        }
      }
    }
  }
}
