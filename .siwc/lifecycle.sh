#!/usr/bin/env bash
# Read-only state reconciliation; never repeat a lifecycle POST.
# An ambiguous JSON decoder error is not a success receipt.
siwc_state() {
  local data
  data="$(gh api "user/codespaces/$SPACE" 2>/dev/null)" || return 1
  [[ -n "$data" ]] || return 75
  jq -er --arg space "$SPACE" 'select(.name == $space and .repository.full_name == "nomuonji/my-portal" and .owner.login == "nomuonji") | .state | select(type == "string" and length > 0)' <<<"$data" 2>/dev/null
}
siwc_post_once() {
  local action="$1" diagnostic
  [[ "$action" == "start" || "$action" == "stop" ]] || return 1
  if diagnostic="$(gh api -X POST "user/codespaces/$SPACE/$action" --silent 2>&1)"; then return 0; fi
  if [[ "$diagnostic" == "unexpected end of JSON input" ]]; then
    echo "LIFECYCLE RESPONSE AMBIGUOUS: read-only state verification; no POST retry" >&2
    return 0
  fi
  echo "::error::Codespace $action request failed; no retry" >&2
  return 1
}
siwc_start_and_wait() {
  local state rc i
  state="$(siwc_state)" || return 1
  case "$state" in
    Available) return 0;;
    Shutdown) siwc_post_once start || return 1;;
    *) echo "::error::Unexpected initial state; no takeover" >&2; return 1;;
  esac
  for ((i=0;i<30;i++)); do
    if state="$(siwc_state)"; then
      case "$state" in
        Available) return 0;;
        Shutdown|Starting|Provisioning) ;;
        *) echo "LIFECYCLE TRANSITION: unknown state; read-only wait, no takeover" >&2;;
      esac
    else
      rc=$?; [[ "$rc" == 75 ]] || return 1
    fi
    sleep 4
  done
  echo "::error::Codespace availability not confirmed" >&2; return 1
}
siwc_stop_and_wait() {
  local state rc i sent=0
  for ((i=0;i<24;i++)); do
    if state="$(siwc_state)"; then
      case "$state" in
        Shutdown) return 0;;
        Available) if [[ "$sent" == 0 ]]; then sent=1; siwc_post_once stop || return 1; fi;;
        Starting|Provisioning|ShuttingDown) ;;
        *) echo "LIFECYCLE TRANSITION: unknown state; read-only wait, no stop request" >&2;;
      esac
    else
      rc=$?; [[ "$rc" == 75 ]] || return 1
    fi
    sleep 5
  done
  echo "::error::Shutdown not confirmed; check Codespaces UI" >&2; return 1
}

# Local mocks only: no API, no secret, no real lifecycle calls.
if [[ "${BASH_SOURCE[0]}" == "$0" && "${1:-}" == "--self-test" ]]; then
  set -euo pipefail
  tmp="$(mktemp -d)"
  trap 'rm -rf -- "$tmp"' EXIT
  SPACE=mock-space
  sleep() { :; }
  gh() {
    if [[ "$*" == "api -X POST user/codespaces/$SPACE/start --silent" || "$*" == "api -X POST user/codespaces/$SPACE/stop --silent" ]]; then
      printf "%s\n" "$3 $4" >>"$tmp/posts"
      case "$mock_result" in
        ambiguous) echo "unexpected end of JSON input" >&2; return 1;;
        limit) echo "HTTP 429" >&2; return 1;;
        success) return 0;;
      esac
    fi
    [[ "$*" == "api user/codespaces/$SPACE" ]] || return 1
    local st; st="$(head -n1 "$tmp/states")"; tail -n+2 "$tmp/states" >"$tmp/next"; mv "$tmp/next" "$tmp/states"
    case "$st" in
      EMPTY) return 0;;
      ERROR) return 1;;
      BAD_OWNER) printf '{"name":"%s","repository":{"full_name":"wrong/repo"},"owner":{"login":"wrong"},"state":"Available"}\n' "$SPACE";;
      *) printf '{"name":"%s","repository":{"full_name":"nomuonji/my-portal"},"owner":{"login":"nomuonji"},"state":"%s"}\n' "$SPACE" "$st";;
    esac
  }
  reset() { : >"$tmp/posts"; printf "%s\n" "$@" >"$tmp/states"; }
  mock_result=ambiguous; reset Shutdown EMPTY UnknownTransition Starting Available
  siwc_start_and_wait; [[ "$(wc -l <"$tmp/posts")" == 1 ]]; grep -q "/start" "$tmp/posts"
  mock_result=success; reset Starting UnknownTransition Available ShuttingDown UnknownTransition Shutdown
  siwc_stop_and_wait; [[ "$(wc -l <"$tmp/posts")" == 1 ]]; grep -q "/stop" "$tmp/posts"
  mock_result=limit; reset Shutdown Available
  if siwc_start_and_wait; then exit 1; fi; [[ "$(wc -l <"$tmp/posts")" == 1 ]]; [[ "$(cat "$tmp/states")" == Available ]]
  mock_result=success; reset BAD_OWNER
  if siwc_start_and_wait; then exit 1; fi; [[ ! -s "$tmp/posts" ]]
  mock_result=success; reset UnknownTransition
  if siwc_start_and_wait; then exit 1; fi; [[ ! -s "$tmp/posts" ]]
  reset Shutdown $(printf "UnknownTransition %.0s" {1..30})
  if siwc_start_and_wait; then exit 1; fi; [[ "$(wc -l <"$tmp/posts")" == 1 ]]
  reset $(printf "UnknownTransition %.0s" {1..24})
  if siwc_stop_and_wait; then exit 1; fi; [[ ! -s "$tmp/posts" ]]
  echo "LIFECYCLE MOCK TEST OK"
fi
