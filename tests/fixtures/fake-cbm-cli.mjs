const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
console.error("level=warn fake cbm noise on stderr");
if (args[0] !== "cli" || !args.includes("trace_path")) {
  console.error("unsupported invocation: " + args.join(" "));
  process.exit(2);
}
console.log("info: log line on stdout before the payload");
console.log(
  JSON.stringify({
    function: flag("--function-name"),
    project: flag("--project"),
    direction: flag("--direction"),
    depth: Number(flag("--depth")),
    callers: [{ name: "search", hop: 1 }],
  }),
);
console.log("info: trailing log line");
