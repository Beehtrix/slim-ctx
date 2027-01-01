import { COMMANDS, FLAGS, SHELLS } from './cli-metadata.js';

const commands = Object.keys(COMMANDS);
const flags = FLAGS.flatMap(([names]) => names);
const words = (items) => items.join(' ');
const valueCases = (line) => FLAGS.filter(([, value]) => value).map(([names, , , choices]) =>
  '    ' + names.join('|') + ') ' + (choices ? line(choices) : 'return') + ' ;;').join('\n');

function bash() {
  return `_slim_ctx() {
  local cur="\${COMP_WORDS[COMP_CWORD]}" prev="\${COMP_WORDS[COMP_CWORD-1]}" i
  COMPREPLY=()
  for ((i=1; i<COMP_CWORD; i++)); do
    [[ "\${COMP_WORDS[i]}" == -- ]] && return
  done
  if [[ "$COMP_CWORD" == 2 && "\${COMP_WORDS[1]}" == completions ]]; then
    COMPREPLY=( $(compgen -W '${words(SHELLS)}' -- "$cur") )
    return
  fi
  case "$prev" in
${valueCases((choices) => "COMPREPLY=( $(compgen -W '" + words(choices) + "' -- \"$cur\") ); return")}
  esac
  if [[ "$COMP_CWORD" == 1 ]]; then
    COMPREPLY=( $(compgen -W '${words([...commands, ...flags])}' -- "$cur") )
  else
    COMPREPLY=( $(compgen -W '${words(flags)}' -- "$cur") )
  fi
}
complete -F _slim_ctx slim-ctx
`;
}

function zsh() {
  return `#compdef slim-ctx
_slim_ctx() {
  local i
  for ((i=2; i<CURRENT; i++)); do
    [[ "$words[i]" == -- ]] && return
  done
  if (( CURRENT == 3 )) && [[ "$words[2]" == completions ]]; then
    compadd -- ${words(SHELLS)}
    return
  fi
  case "$words[CURRENT-1]" in
${valueCases((choices) => 'compadd -- ' + words(choices) + '; return')}
  esac
  if (( CURRENT == 2 )); then
    compadd -- ${words([...commands, ...flags])}
  else
    compadd -- ${words(flags)}
  fi
}
compdef _slim_ctx slim-ctx
`;
}

function fish() {
  const before = '__slim_ctx_before_separator';
  const options = FLAGS.map(([names, value, , choices]) => {
    const switches = names.map((name) => name.startsWith('--')
      ? '-l ' + name.slice(2) : '-s ' + name.slice(1)).join(' ');
    return "complete -c slim-ctx -f -n '" + before + "; and not __fish_seen_subcommand_from completions' " +
      switches + (value ? ' -r' : '') + (choices ? " -a '" + words(choices) + "'" : '');
  });
  return [
    'function ' + before,
    '    not contains -- -- (commandline -opc)',
    'end',
    'complete -c slim-ctx -f',
    "complete -c slim-ctx -f -n '" + before + "; and test (count (commandline -opc)) -eq 1' -a '" + words(commands) + "'",
    "complete -c slim-ctx -f -n '" + before + "; and __fish_seen_subcommand_from completions' -a '" + words(SHELLS) + "'",
    ...options, '',
  ].join('\n');
}

function pwsh() {
  const literals = (items) => '@(' + items.map((item) => "'" + item + "'").join(', ') + ')';
  const valueFlags = FLAGS.filter(([, value]) => value).flatMap(([names]) => names);
  const choiceCases = FLAGS.filter(([, , , choices]) => choices).map(([names, , , choices]) =>
    '    elseif ($previous -in ' + literals(names) + ') { $candidates = ' + literals(choices) + ' }').join('\n');
  return `Register-ArgumentCompleter -Native -CommandName slim-ctx -ScriptBlock {
    param($wordToComplete, $commandAst, $cursorPosition)
    $prior = @($commandAst.CommandElements | Select-Object -Skip 1 |
        Where-Object { $_.Extent.EndOffset -le ($cursorPosition - $wordToComplete.Length) } |
        ForEach-Object { $_.Extent.Text })
    if ($prior -contains '--') { return }
    $previous = if ($prior.Count) { $prior[-1] } else { '' }
    if ($prior.Count -eq 1 -and $previous -eq 'completions') { $candidates = ${literals(SHELLS)} }
${choiceCases}
    elseif ($previous -in ${literals(valueFlags)}) { return }
    elseif ($prior.Count -eq 0) { $candidates = ${literals([...commands, ...flags])} }
    else { $candidates = ${literals(flags)} }

    foreach ($candidate in $candidates) {
        if ($candidate.StartsWith($wordToComplete, [StringComparison]::OrdinalIgnoreCase)) {
            [System.Management.Automation.CompletionResult]::new($candidate, $candidate, 'ParameterValue', $candidate)
        }
    }
}
`;
}

export function generateCompletions(shell) {
  switch (shell) {
    case 'bash': return bash();
    case 'zsh': return zsh();
    case 'fish': return fish();
    case 'pwsh': return pwsh();
    default: throw new Error('completions requires one of: ' + SHELLS.join(', '));
  }
}
