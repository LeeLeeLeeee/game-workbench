#!/bin/sh
# heartbeat for the THREE zombie jobs only (scope update: werewolf is owned by another process)
cd /Users/iyeonghyeon/agent-lab/game-workbench || exit 1
A=examples/sprite-lab/art/make/.animations
for d in a5954ca628562e37/63bdf89b-e285-45c2-a01e-059130644fcc a5954ca628562e37/a1f90ecd-d5b4-4ce5-813e-c19684fabb39 a5954ca628562e37/e25ad01f-e522-4a85-9b20-4f5bef3f1371; do
  /Users/iyeonghyeon/.pyenv/shims/python3 tools/animate/clip.py heartbeat "$PWD/$A/$d"
done
