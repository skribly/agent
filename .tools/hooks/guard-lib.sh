# guard-lib.sh: functions shared by the Skribly git hooks (sourced, never run).
# The branch model: main receives only merges from develop. These helpers
# answer "is this commit (or this merge result) already in develop" and print the
# refusal messages. git writes MERGE_HEAD only after pre-merge-commit has run, so
# for a clean merge the hook compares the merged tree with the tree of develop.

guard_fail() {
  printf 'guard: %s\n' "$*" >&2
  exit 1
}

guard_branch() {
  git symbolic-ref --short -q HEAD 2>/dev/null
}

guard_in_develop() {
  for ref in refs/heads/develop $(git for-each-ref --format='%(refname)' 'refs/remotes/*/develop'); do
    if git rev-parse -q --verify "$ref^{commit}" >/dev/null 2>&1 && git merge-base --is-ancestor "$1" "$ref" 2>/dev/null; then
      return 0
    fi
  done
  return 1
}

guard_tree_is_develop() {
  tree=$(git write-tree 2>/dev/null) || return 1
  for ref in refs/heads/develop $(git for-each-ref --format='%(refname)' 'refs/remotes/*/develop'); do
    if git rev-parse -q --verify "$ref^{commit}" >/dev/null 2>&1 && [ "$(git rev-parse "$ref^{tree}")" = "$tree" ]; then
      return 0
    fi
  done
  return 1
}

guard_require_develop_merge() {
  merge_head=$(git rev-parse -q --verify MERGE_HEAD 2>/dev/null) || guard_fail "a commit straight on main is refused. Commit on develop (git checkout develop), then: git checkout main && git merge --no-ff develop"
  guard_in_develop "$merge_head" || guard_fail "main takes only merges of develop, and the commit being merged is not in develop. Merge it into develop first."
}

guard_require_clean_develop_merge() {
  if git rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
    guard_require_develop_merge
  fi
  guard_tree_is_develop || guard_fail "main takes only merges of develop: the result of this merge is not the content of develop. Merge the work into develop first."
}
