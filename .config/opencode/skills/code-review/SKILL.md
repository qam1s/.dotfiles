---
name: code-review
description: "Review changes along two axes: Code and Spec."
---

Review the changes in a PR along two axes:

- **Code**: does the code conform to this repo's documented coding standards?
- **Spec**: does the code faithfully implement the originating spec?

The review target is the PR diff and its commits. Both axes run as parallel sub-agents so they don't pollute each other's context; this skill then aggregates their findings.

## Spec

The spec always lives in `docs/`: find the file matching the branch name or feature. If there is none, skip the Spec sub-agent and note it in the report.

## Standards

Sources: anything in the repo that documents how code should be written (`CODING_STANDARDS.md`, `CONTRIBUTING.md`, etc.).

On top of those, the Code axis always carries the Fowler smell baseline (*Refactoring*, ch. 3), even when the repo documents nothing:

- **The repo overrides:** a documented repo standard wins; where it endorses what the baseline would flag, suppress the smell.
- **Always a judgement call:** each smell is a heuristic ("possible Feature Envy"), never a hard violation; skip anything tooling already enforces.

Smells (*what it is* → *how to fix*):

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

## Sub-agents

The **Code sub-agent** gets the PR diff, the commit list, the standards-source files, and the full smell baseline. Brief: "Per file or hunk: (a) violations of documented standards, citing the standard (file + rule); (b) baseline smells, quoting the hunk. Standard breaches can be hard, smells are always judgement calls; a repo standard overrides the baseline. Skip anything tooling enforces. Under 400 words."

The **Spec sub-agent** gets the PR diff, the commit list, and the spec. Brief: "(a) requirements missing or partial; (b) behaviour that wasn't asked for (scope creep); (c) requirements implemented wrong. Quote the spec line for each finding. Under 400 words."

## Aggregation

Present the reports under `## Code` and `## Spec` headings, verbatim or lightly cleaned. Do not merge or rerank findings: the axes are deliberately separate.

End with one line: total findings per axis and the worst issue within each axis. Don't pick a single winner across axes.

## Why two axes

A change can pass one axis and fail the other:

- every standard followed, but the wrong thing implemented → **Code pass, Spec fail**;
- exactly what the spec asked, but project conventions broken → **Spec pass, Code fail**.

Reporting them separately stops one axis from masking the other.
