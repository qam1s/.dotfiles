---
name: code-review
description: "Review changes against coding standards."
---

Review the changes in a PR against general coding standards, with this repo's documented standards as an addendum when they exist.

The review target is the PR diff and its commits. The review runs as a sub-agent so it doesn't pollute the main context. This skill then aggregates its findings.

## Standards

The Fowler smell baseline (_Refactoring_, ch. 3):

- **Repo-specific standards are an addendum:** when the repo documents how code should be written (`CODING_STANDARDS.md`, `CONTRIBUTING.md`, etc.), apply them too. Where a repo standard endorses what the baseline would flag, suppress the smell.
- **Always a judgement call:** each smell is a heuristic ("possible Feature Envy"), never a hard violation; skip anything tooling already enforces.

Smells (_what it is_ → _how to fix_):

- **Mysterious Name**: the name doesn't reveal what the function does or what the variable holds. → rename it; if no honest name comes, the design's murky.
- **Duplicated Code**: the same logic appears in more than one hunk or file. → extract the shared shape.
- **Feature Envy**: a method reaches into another object's data more than its own. → move the method onto that data.
- **Data Clumps**: the same few fields or params keep travelling together. → bundle them into one type.
- **Primitive Obsession**: a primitive or string stands in for a domain concept. → give the concept its own type.
- **Repeated Switches**: the same `switch`/`if`-cascade on the same type recurs. → polymorphism, or one shared map.
- **Shotgun Surgery**: one logical change forces scattered edits across many files. → gather what changes together into one module.
- **Divergent Change**: one file is edited for several unrelated reasons. → split it by reason.
- **Speculative Generality**: abstraction for needs the spec doesn't have. → delete it until a real need shows.
- **Message Chains**: long `a.b().c().d()` navigation. → hide the walk behind one method.
- **Middle Man**: a class or function that mostly just delegates. → cut it, call the target direct.
- **Refused Bequest**: a subclass ignores most of what it inherits. → composition instead of inheritance.

## Sub-agent

The **Code sub-agent** gets the PR diff, the commit list, the repo standards-source files (if any), and the full smell baseline. Brief: "Per file or hunk: (a) baseline smells, quoting the hunk; (b) violations of documented repo standards, citing the standard (file + rule). Smells are always judgement calls; repo standards can be hard breaches and override the baseline. Skip anything tooling enforces. Give each finding on one line with its file/hunk and citation; report only findings, no summary."

## Report

Present the report under the `## Code`. End with one line: total findings and the worst issue.
