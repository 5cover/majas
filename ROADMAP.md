# Roadmap

## Develop the reading experience

- Evaluate source-line links, running headers, deeper navigation controls, directory and corpus size totals.
- Consider a configurable empty-file policy, suppression of individual headings, excerpt ranges and more specialized preambles after reading real editions. Keep the initial empty-file and heading behavior intact.
- Consider a way to export a bundled preamble for editing if distributing its readable source proves inconvenient.

## Broaden publication formats

- Add EPUB as an output adapter. Investigate narrow-screen line wrapping, reading order, portable navigation and typography independently of paginated Typst assumptions. Produce reflowable publications with an explicit reading order, hierarchical navigation and syntax highlighting, without requiring global pagination.
- Evaluate metadata-aware Markdown output and interpreted Markdown bodies. Ordinary Markdown files can already be published literally.
- Consider further structured inputs only when a concrete reading or authoring workflow needs them.

## Maintain larger collections

- Explore a synchronization operation that reports unplaced additions and possible renames while respecting editorial choices. Consider coverage across several volumes.
- Explore publishing from a Git revision or bare repository, separate from the working-tree workflow.
- Evaluate linked-source or read-at-compile-time Typst generation only if measured publication costs justify a separate, explicitly nonportable mode. Keep the self-contained contract as the baseline.

## Publishing the Linux kernel

The ambition to publish the entire Linux kernel as a single manuscript provides a common objective for several developments in majas. Beyond the editorial curiosity of such a publication, the scale and diversity of the repository make it a valuable test of the conversion architecture.

- Metadata-aware Markdown output. Extend the existing Markdown adapter to interpret content metadata and generate appropriately fenced and language-annotated code blocks, while preserving its current behavior in the absence of metadata. This should enable the generation of a complete `linux.md` without a compilation step. Heading reconciliation and the relation to the existing `content.md` convention.
- Streaming serialization. Allow output adapters to emit content incrementally, overcoming runtime limits on individual string sizes and avoiding unnecessary memory consumption. Retain the in-memory IR and the separation between conversion and I/O.
- Performance characterization. Use progressively larger subsets of the kernel to investigate the scaling behavior of majas and external rendering engines. Measure source volume, file count, memory consumption and processing costs independently. Optimize where the measurements justify additional complexity.
- Multiple volumes. Very large corpora may exceed the practical limits for storing and reading a single-file manuscript: permit decomposition in several modules at the root level in the declared composition.

The Linux kernel is a motivating use case and a scalability benchmark. Any resulting architectural improvements should remain general-purpose and preserve the simplicity, determinism and content fidelity of majas.

## Customizable highlighting

- Permit customization of syntax highligting: custom language mappings, new languages, separating language grammar from color themes.
- Make Monokai Focus / Decleme-generated themes consumable
