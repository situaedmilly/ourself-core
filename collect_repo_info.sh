#!/bin/bash
repo_path=$1
repo_name=$2

if [ ! -d "$repo_path/.git" ]; then
    echo "Error: $repo_path is not a git repository."
    exit 1
fi

cd "$repo_path"

# current_head_sha
head_sha=$(git rev-parse HEAD)

# current_branch
branch=$(git rev-parse --abbrev-ref HEAD)
if [ "$branch" == "HEAD" ]; then
    branch="detached"
fi

# remote_urls
remotes=$(git remote -v | grep '(fetch)' | awk '{print $2}' | sort -u | xargs | tr ' ' ',')

# remote_tracking_branches
tracking_branches=$(git branch -r | grep -v "origin/HEAD" | sed 's/^[[:space:]]*//' | xargs | tr ' ' ',')

# last_commit_info
last_commit=$(git log -1 --format="%h %an <%ae> %ad %s" --date=short)

echo "repo_path: $repo_path"
echo "repo_name: $repo_name"
echo "remote_urls: $remotes"
echo "current_head_sha: $head_sha"
echo "current_branch: $branch"
echo "remote_tracking_branches: $tracking_branches"
echo "last_commit_info: $last_commit"
echo "---"
