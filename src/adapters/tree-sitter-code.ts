import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Language, Parser, type Node as SyntaxNode } from "web-tree-sitter";
import { estimateTokens } from "../core/chunking.js";
import { chunkPlainText } from "../core/code.js";
import type { CodeChunker } from "../core/ports.js";
import type { ChunkDraft, ChunkerConfig } from "../core/types.js";

const require = createRequire(import.meta.url);

const GRAMMAR_FILES: Record<string, string> = {
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  javascript: "tree-sitter-javascript.wasm",
  python: "tree-sitter-python.wasm",
  go: "tree-sitter-go.wasm",
  rust: "tree-sitter-rust.wasm",
  ruby: "tree-sitter-ruby.wasm",
  java: "tree-sitter-java.wasm",
  c: "tree-sitter-c.wasm",
  cpp: "tree-sitter-cpp.wasm",
  c_sharp: "tree-sitter-c_sharp.wasm",
  php: "tree-sitter-php.wasm",
  kotlin: "tree-sitter-kotlin.wasm",
  lua: "tree-sitter-lua.wasm",
  swift: "tree-sitter-swift.wasm",
  elixir: "tree-sitter-elixir.wasm",
  dart: "tree-sitter-dart.wasm",
  css: "tree-sitter-css.wasm",
  vue: "tree-sitter-vue.wasm",
  solidity: "tree-sitter-solidity.wasm",
};

const TS_SYMBOLS = new Set([
  "function_declaration",
  "generator_function_declaration",
  "class_declaration",
  "abstract_class_declaration",
  "interface_declaration",
  "type_alias_declaration",
  "enum_declaration",
  "module",
  "internal_module",
]);
const PY_SYMBOLS = new Set(["function_definition", "class_definition"]);
const GO_SYMBOLS = new Set(["function_declaration", "method_declaration", "type_declaration"]);
const RUST_SYMBOLS = new Set([
  "function_item",
  "struct_item",
  "enum_item",
  "trait_item",
  "impl_item",
  "mod_item",
  "macro_definition",
  "union_item",
  "type_item",
  "const_item",
  "static_item",
]);
const GENERIC_SYMBOLS = new Set([
  "function_declaration",
  "function_definition",
  "function_item",
  "method_declaration",
  "method_definition",
  "method",
  "class_declaration",
  "class_definition",
  "class_specifier",
  "class",
  "struct_item",
  "struct_specifier",
  "struct_declaration",
  "interface_declaration",
  "trait_item",
  "enum_declaration",
  "enum_item",
  "enum_specifier",
  "type_alias_declaration",
  "type_declaration",
  "type_item",
  "impl_item",
  "namespace_declaration",
  "object_declaration",
]);

function symbolTypes(language: string): Set<string> {
  if (language === "typescript" || language === "tsx" || language === "javascript") return TS_SYMBOLS;
  if (language === "python") return PY_SYMBOLS;
  if (language === "go") return GO_SYMBOLS;
  if (language === "rust") return RUST_SYMBOLS;
  return GENERIC_SYMBOLS;
}

interface Candidate {
  name: string;
  text: string;
}

function declarationName(node: SyntaxNode): string | undefined {
  const name = node.childForFieldName("name");
  if (name?.text.trim()) return name.text.trim();
  const type = node.childForFieldName("type");
  if (type?.text.trim()) return type.text.trim();
  for (const child of node.namedChildren) {
    if (
      ["identifier", "type_identifier", "property_identifier", "field_identifier", "constant"].includes(child.type) &&
      child.text.trim()
    ) {
      return child.text.trim();
    }
    if (child.type === "type_spec") {
      const inner = child.childForFieldName("name")?.text.trim();
      if (inner) return inner;
    }
  }
  return undefined;
}

function addDeclaration(node: SyntaxNode, textNode: SyntaxNode, types: Set<string>, out: Candidate[]): void {
  if (node.type === "lexical_declaration" || node.type === "variable_declaration") {
    const declarators = node.namedChildren.filter((child) => child.type === "variable_declarator");
    for (const declarator of declarators) {
      const name = declarator.childForFieldName("name")?.text.trim();
      if (!name || !/^[A-Za-z_$][\w$]*$/.test(name)) continue; // skip destructuring patterns
      out.push({ name, text: declarators.length === 1 ? textNode.text : declarator.text });
    }
    return;
  }
  if (!types.has(node.type)) return;
  const name = declarationName(node);
  out.push({ name: name || "(anonymous)", text: textNode.text });
}

function collect(children: SyntaxNode[], types: Set<string>, out: Candidate[]): void {
  for (const node of children) {
    if (node.type === "export_statement") {
      const inner =
        node.childForFieldName("declaration") ??
        node.namedChildren.find(
          (child) => types.has(child.type) || child.type === "lexical_declaration" || child.type === "variable_declaration",
        );
      if (inner) addDeclaration(inner, node, types, out);
      continue;
    }
    if (node.type === "decorated_definition") {
      const inner = node.childForFieldName("definition") ?? node.namedChildren.find((child) => types.has(child.type));
      if (inner) addDeclaration(inner, node, types, out);
      continue;
    }
    addDeclaration(node, node, types, out);
  }
}

/**
 * Symbol-aware code chunker backed by web-tree-sitter and @repomix/tree-sitter-wasms.
 * One chunk per top-level symbol (exported declarations, functions, classes, types, ...).
 * Falls back to plain line chunks when a grammar is missing, a parse has errors, or no symbols are found.
 */
export class TreeSitterCodeChunker implements CodeChunker {
  private static init: Promise<void> | null = null;
  private static readonly languages = new Map<string, Promise<Language>>();

  async chunk(request: {
    path: string;
    language: string;
    source: string;
    cfg: ChunkerConfig;
  }): Promise<ChunkDraft[]> {
    const baseTitle = request.path.replace(/\\/g, "/").split("/").pop() ?? request.path;
    const grammarFile = GRAMMAR_FILES[request.language];
    if (!grammarFile) return chunkPlainText(request.source, request.cfg, baseTitle);
    let parser: Parser | null = null;
    let tree: ReturnType<Parser["parse"]> | null = null;
    try {
      const language = await this.loadLanguage(grammarFile);
      parser = new Parser();
      parser.setLanguage(language);
      tree = parser.parse(request.source);
      if (!tree || tree.rootNode.hasError) return chunkPlainText(request.source, request.cfg, baseTitle);
      const candidates: Candidate[] = [];
      collect(tree.rootNode.namedChildren, symbolTypes(request.language), candidates);
      if (candidates.length === 0) return chunkPlainText(request.source, request.cfg, baseTitle);
      const drafts: ChunkDraft[] = [];
      const push = (title: string, content: string): void => {
        const trimmed = content.trim();
        if (!trimmed) return;
        drafts.push({
          seq: drafts.length,
          title: title.slice(0, 120),
          content: trimmed,
          tokens: estimateTokens(trimmed),
        });
      };
      for (const candidate of candidates) {
        const content = candidate.text.trim();
        if (!content) continue;
        if (estimateTokens(content) <= request.cfg.maxTokens) {
          push(candidate.name, content);
          continue;
        }
        for (const part of chunkPlainText(content, request.cfg, candidate.name)) push(candidate.name, part.content);
      }
      return drafts;
    } catch {
      return chunkPlainText(request.source, request.cfg, baseTitle);
    } finally {
      tree?.delete();
      parser?.delete();
    }
  }

  private loadLanguage(grammarFile: string): Promise<Language> {
    let pending = TreeSitterCodeChunker.languages.get(grammarFile);
    if (!pending) {
      pending = (async () => {
        if (!TreeSitterCodeChunker.init) TreeSitterCodeChunker.init = Parser.init();
        await TreeSitterCodeChunker.init;
        const wasmDir = join(dirname(require.resolve("@repomix/tree-sitter-wasms/package.json")), "out");
        return Language.load(join(wasmDir, grammarFile));
      })();
      TreeSitterCodeChunker.languages.set(grammarFile, pending);
    }
    return pending;
  }
}
