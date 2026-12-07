# cockpit

Painel para o popup do Herdr: cada tab com o repositório, a branch, o que está
sujo e o que está atrás. Só lê — não muda branch, não faz stage, não mexe em
pane.

```
 cockpit · herdr  workspace: projects (ctrl+a: todas)        agora   17 tabs · 4 sujos · 1 atrás
    tab                          repo                    branch              sujo      ↑↓  último
 ●  ciphera                      ciphera                 feature/vault-acce…     —       —    há 3d
 ·  api                       api                  chore/adopt-v6.6.0     13       —    há 2d
 ·  vaultwarden-and-acme-…     tools                   main                    3      ↓4    há 3d
 ✓  gaffer                       gaffer-soccer-sim…      feature/gaffer-fee…     —       —    há 1h
```

## Como funciona

Um único processo, sem daemon:

1. `herdr workspace list` dá as workspaces; `herdr tab list` e
   `herdr pane list --workspace` dão as tabs e o `cwd` de cada uma.
2. Cada `cwd` distinto é medido uma vez com um só `sh`: `git status
   --porcelain=v2 --branch`, `git log -1` e `git rev-parse --git-dir
   --git-common-dir` (para saber se é worktree ligada).
3. A tela desenha e recarrega sozinha a cada 15 s, ou quando você aperta
   `ctrl+r`.

Numa máquina com 10 workspaces, 125 tabs e 114 diretórios distintos, uma
coleta inteira leva ~200 ms (16 repositórios em paralelo).

### Cache de primeira pintura

A coleta é rápida, mas não instantânea. Então o painel grava o último retrato
em `~/.local/state/cockpit/snapshot.json` e, ao abrir, pinta esse cache em
~4 ms enquanto a coleta roda atrás. O cabeçalho mostra `cache há 2m` para
deixar claro que o número ainda não é fresco; quando a coleta termina, troca
pelo valor novo.

O cache é só atalho de pintura, não fonte de verdade: se estiver corrompido ou
de outra versão, é ignorado. Dá para apontar outro lugar com
`COCKPIT_CACHE=/caminho/snapshot.json`.

## Teclas

Os comandos usam `ctrl+...` de propósito. Letras soltas colidem com o
typeahead da tabela: `r` pularia para um repo que começa com `r` em vez de
recarregar.

| tecla | o que faz |
|---|---|
| `↑` `↓` | escolhe a tab |
| `enter` | detalhes do repo e dos agentes |
| `esc` | volta |
| `/` | filtra por workspace, tab, repo, branch, agente |
| `ctrl+a` | alterna entre a workspace atual e todas |
| `ctrl+r` | recarrega agora |
| `ctrl+c` | sai |

## MCP

`cockpit mcp` sobe um servidor MCP em stdin/stdout, só leitura, sem abrir o
popup:

| tool | o que devolve |
|---|---|
| `list_tabs` | tabs com repo, branch, sujeira, ahead/behind e agentes (filtros `workspace` e `onlyDirty`) |
| `get_tab` | uma tab pelo id, com o repositório e os agentes |

Se o cache tiver mais de 30 s, a tool coleta na hora antes de responder.

```json
"mcp": {
  "cockpit": { "type": "local", "command": ["cockpit", "mcp"], "enabled": true }
}
```

## Instalação

```sh
npm install
npm run build          # binário nativo com scriptc (opcional)
ln -sfn "$PWD/bin/cockpit" ~/.local/bin/cockpit
cockpit
```

O `bin/cockpit` resolve o próprio symlink e prefere `cockpit-bin` (nativo);
sem ele, cai para `node src/main.ts`. Precisa de `herdr` no `PATH` e do Herdr
rodando.

O `scriptc` compila 100% deste programa — inclusive o `child_process` que
chama `herdr` e `git` — então o nativo é o mesmo código, sem reescrita.

## Keybinding no Herdr

Escolha uma tecla que não exista no seu `config.toml` **nem** nos defaults
(`herdr --default-config`). A entrada abaixo só adiciona:

```toml
[[keys.command]]
key = "prefix+a"
type = "popup"
command = "cockpit"
description = "cockpit: tabs, repos e git"
width = "92%"
height = "85%"
```

Depois: `herdr config check && herdr server reload-config`.

## Auditoria de MCP (`ctrl+m`)

A tela padrão mostra as tabs; `ctrl+m` troca para a visão `mcp`, que lê
`mcp-audit panel --json` e resume por máquina: servers, high/medium/low, o
primeiro achado e a coluna `pol` (conformidade com a política). `enter` abre os achados do host, `esc` volta, `ctrl+r`
recalcula. A coleta roda por SSH sob demanda — sem daemon — e fica em cache por
2 minutos.

- binário: `MCP_AUDIT_BIN` (default `mcp-audit` no `PATH`)
- política: `MCP_AUDIT_POLICY` (default `~/.config/mcp-audit/policy.toml`, se existir)
- empresa: `MCP_AUDIT_COMPANY=0` esconde hosts com tag `company`
- o mesmo dado aparece como tool `mcp_audit` no modo `cockpit mcp`

## Limites

- Diretório que não é repositório git aparece com `—`; não é erro.
- O painel assume que a tab tem um diretório principal (o `cwd` mais comum
  entre os panes dela).
- Não consulta GitHub, então não mostra PR. Isso fica para o `fila`.
- Se o Herdr não estiver rodando, a tela mostra o erro da CLI em vez de uma
  lista vazia.
