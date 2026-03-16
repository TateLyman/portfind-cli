# portfind-cli

Find what's using a port, kill it, or find an open port. Zero dependencies.

Developers constantly run into "port already in use" errors. `portfind` gives you instant answers and quick fixes from the command line.

## Installation

```bash
npm install -g portfind-cli
```

## Usage

### Check what's using a port

```bash
portfind 3000
```

Shows the process name, PID, and user occupying port 3000.

### Kill the process on a port

```bash
portfind 3000 --kill
```

Finds the process using port 3000 and terminates it.

### Find an available port

```bash
portfind --free
```

Returns a random available port.

```bash
portfind --free 3000
```

Finds the next available port starting from 3000. Useful when your preferred port is taken.

### Scan a port range

```bash
portfind --scan 3000-3010
```

Scans ports 3000 through 3010 and reports which are in use and which are free.

### List all listening ports

```bash
portfind --list
```

Displays every listening port on your machine along with its process name and PID.

## Platform Support

| Platform | Method |
|----------|--------|
| macOS    | `lsof` |
| Linux    | `lsof` |
| Windows  | `netstat` |

## Examples

```
$ portfind 8080
  PORT   PID     PROCESS          USER
  8080   12345   node             tate

$ portfind --scan 3000-3005
  Scanning ports 3000-3005...

  PORT   STATUS   PID     PROCESS
  3000   IN USE   12345   node
  3001   FREE     -       -
  3002   FREE     -       -
  3003   IN USE   12400   python3
  3004   FREE     -       -
  3005   FREE     -       -

  3 free, 2 in use

$ portfind --free 8080
  Port 8080 is available.
```

## Requirements

- Node.js >= 14.0.0
- No external dependencies

## License

MIT - Tate Lyman

---

## Support

If you find this useful, consider supporting the project:

[![Built on Solana](https://img.shields.io/badge/Built%20on-Solana-9945FF?style=flat&logo=solana&logoColor=white)](https://solana.com)

**SOL Wallet:** `NaTTUfDDQ8U1RBqb9q5rz6vJ22cWrrT5UAsXuxnb2Wr`

- [DevTools.run](https://devtools-site-delta.vercel.app) — Free developer tools
- [@solscanitbot](https://t.me/solscanitbot) — Solana trading bot on Telegram
- [GitHub Sponsors](https://github.com/sponsors/TateLyman)
