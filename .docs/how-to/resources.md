# Resources

The **Resources** view shows how much memory and processor every pane of Skribly Agent takes, counting its whole
process tree: the agent, its shells, test runners, dev servers and headless browsers. With many agents a laptop runs
out of memory and it is hard to see which agent is the reason; this view puts the panes side by side with the machine's
free memory, swap and free disk space, and says in words when free memory or disk space is short.

← [Documentation index](../README.md)

![The Resources view with one pane opened](../screenshots/resources.jpg)

## How to open it

- Open **Project** in the sidebar and choose **Resources**, or
- open the command palette (`⌘K` / `Ctrl+K`) and choose **Resources**.

The view has no number shortcut. It reads every 3 seconds **only while it is open and the window is visible**. Another
view, a minimised window or a window hidden in the tray reads nothing; coming back reads at once. **Refresh** reads now.

## What it shows

- **App panes**: the memory of all panes' trees together, their processor share and the number of processes.
- **Free memory**: what the system can still give (macOS: free, inactive and speculative pages; Linux:
  `MemAvailable`; Windows: free physical memory), with the total and a bar of the share in use.
- **Swap**: swap in use and its size (Windows: the page file).
- **A warning** when free memory is short: below 12% or under 1 GB it says free memory is short, below 5% (or below 10%
  with swap more than 80% full) it says memory is almost gone. It names the largest pane and what to do.
- **Free disk space**: the space you may still write on the disk that holds your home folder, with its size and a bar
  of the share in use (read with Node's `fs.statfs`, no external command).
- **A disk warning** when the disk runs short: under 10 GB free it says disk space is short, under 2 GB that the disk
  is almost full, in bytes rather than a share, since a build or an install needs the same few gigabytes on any disk.
- **One row per pane**, largest first: memory, processor share, number of processes and listening TCP ports of the
  whole tree. Open a row (click, or `Enter` / `Space`) to see its largest processes (up to eight): process id, memory,
  processor, ports and the command line.

A number the system does not give reads **no data**, never `0`. Windows gives no processor share per process, so that
column reads **no data** there.

### How the numbers are counted

| Number    | macOS                                  | Linux                                   | Windows                            |
| --------- | -------------------------------------- | --------------------------------------- | ---------------------------------- |
| Processes | `ps -axo pid,ppid,rss,pcpu,args`       | `ps -eo pid,ppid,rss,pcpu,args`         | `Win32_Process` (PowerShell)       |
| Memory    | resident memory (RSS)                  | resident memory (RSS)                   | working set                        |
| Processor | recent average share of one core       | average share since the process started | not given                          |
| Ports     | `lsof -iTCP -sTCP:LISTEN` for the tree | `ss -ltnp`                              | `netstat -ano`                     |
| Free      | `vm_stat`, `sysctl vm.swapusage`       | `/proc/meminfo`                         | `Win32_OperatingSystem`, page file |

A pane's tree is the pane's own process and every process whose parent chain leads to it. Memory shared between
processes (for example by several Node workers) counts with each of them, so a tree's total can be higher than what it
really holds. A processor share above 100% means more than one core.

## Actions

- **Go** opens the pane in the Agents view. Helper panes (the Code view's terminal, an install terminal) have no place
  there, so the button is off for them.
- **Copy process line** copies the process id, memory, processor share, ports and command line of one process.
- **Stop…** stops one process of a pane's tree, for example a runaway test runner or a forgotten dev server. The
  confirmation names the command, the process id, the pane and its memory.

### What stopping does and does not do

- It acts only on the process id you chose, never on a name or a pattern.
- Right before it acts, the app reads the process table again and refuses when that process id is no longer in that
  pane's tree, now runs a different command, is the pane's own process (close the pane instead) or is the app itself.
- On macOS and Linux it sends `SIGTERM`, so the program can end cleanly. On Windows the process ends at once.
- The pane and the rest of its tree keep running.

## Keyboard

| Key                   | Action                                                  |
| --------------------- | ------------------------------------------------------- |
| `↑` `↓`, `Home` `End` | Move between panes.                                     |
| `Enter`, `Space`      | Open or close a pane's processes.                       |
| `Tab`                 | Move through the actions of the opened pane.            |
| `Esc`                 | Close the opened pane and return to it; close a dialog. |

## Privacy

The view uses only the operating system's own tools on your machine; it makes no network call, writes nothing and
sends nothing. See the [privacy sheet](../reference/privacy.md) (**Pane processes and the machine's memory**).
