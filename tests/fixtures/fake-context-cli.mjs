const args = process.argv.slice(2);
if (args[0] !== "query" || !args[1] || !args[2]) {
  console.error("usage: context query <library> <topic>");
  process.exit(2);
}
console.log("resolving packages...");
console.log(
  JSON.stringify({
    library: args[1],
    version: "4.6.7",
    results: [{ title: "T1", content: "Docs body for " + args[2], source: "docs/x.mdx" }],
  }),
);
