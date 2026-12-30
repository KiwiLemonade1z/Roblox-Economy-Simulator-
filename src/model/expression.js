/**
 * A tiny, safe arithmetic expression language for custom formulas.
 *
 * Supports numbers, the variable `n`, + - * / % ^, parentheses, unary minus and
 * a fixed list of functions. Nothing is ever passed to eval(). `^` is
 * right-associative and binds tighter than unary minus, exactly as in Luau, so
 * exported formulas mean the same thing in Roblox.
 */

const FUNCTIONS = {
  min: { arity: [1, 8], run: Math.min, luau: "math.min" },
  max: { arity: [1, 8], run: Math.max, luau: "math.max" },
  floor: { arity: [1, 1], run: Math.floor, luau: "math.floor" },
  ceil: { arity: [1, 1], run: Math.ceil, luau: "math.ceil" },
  abs: { arity: [1, 1], run: Math.abs, luau: "math.abs" },
  sqrt: { arity: [1, 1], run: Math.sqrt, luau: "math.sqrt" },
  exp: { arity: [1, 1], run: Math.exp, luau: "math.exp" },
  ln: { arity: [1, 1], run: Math.log, luau: "math.log" },
  log10: { arity: [1, 1], run: Math.log10, luau: "math.log10" },
};

export const EXPRESSION_FUNCTIONS = Object.keys(FUNCTIONS);

const MAX_LENGTH = 300;
const MAX_DEPTH = 40;

function tokenize(source) {
  const tokens = [];
  const pattern = /\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(.))/gy;
  const text = source.trimEnd();
  while (pattern.lastIndex < text.length) {
    const match = pattern.exec(text);
    if (match[1] !== undefined) tokens.push({ type: "number", value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ type: "name", value: match[2] });
    else if ("+-*/%^(),".includes(match[3])) tokens.push({ type: "symbol", value: match[3] });
    else throw new Error(`Unexpected character "${match[3]}" in formula.`);
  }
  return tokens;
}

/** Parse a formula into a syntax tree. Throws a readable Error when invalid. */
export function parseExpression(source) {
  if (typeof source !== "string" || !source.trim()) throw new Error("Formula is empty.");
  if (source.length > MAX_LENGTH) throw new Error(`Formula is longer than ${MAX_LENGTH} characters.`);
  const tokens = tokenize(source);
  let position = 0;
  let depth = 0;
  const peek = (value) => tokens[position]?.type === "symbol" && tokens[position].value === value;
  const accept = (value) => (peek(value) ? (position++, true) : false);
  const expect = (value) => {
    if (!accept(value)) throw new Error(`Expected "${value}" in formula.`);
  };
  const nested = (parse) => {
    if (++depth > MAX_DEPTH) throw new Error("Formula is nested too deeply.");
    const node = parse();
    depth--;
    return node;
  };

  const leftAssociative = (next, operators) => () => {
    let left = next();
    for (;;) {
      const operator = operators.find((candidate) => peek(candidate));
      if (!operator) return left;
      position++;
      left = { type: "binary", operator, left, right: next() };
    }
  };

  const primary = () => {
    const token = tokens[position];
    if (!token) throw new Error("Formula ends unexpectedly.");
    if (token.type === "number") {
      position++;
      return { type: "number", value: token.value };
    }
    if (token.type === "name") {
      position++;
      if (token.value === "n") return { type: "variable" };
      const definition = Object.hasOwn(FUNCTIONS, token.value) ? FUNCTIONS[token.value] : null;
      if (!definition)
        throw new Error(`Unknown name "${token.value}". Use n or: ${EXPRESSION_FUNCTIONS.join(", ")}.`);
      expect("(");
      const args = [nested(sum)];
      while (accept(",")) args.push(nested(sum));
      expect(")");
      if (args.length < definition.arity[0] || args.length > definition.arity[1])
        throw new Error(`Wrong number of arguments for ${token.value}().`);
      return { type: "call", name: token.value, args };
    }
    if (accept("(")) {
      const node = nested(sum);
      expect(")");
      return node;
    }
    throw new Error(`Unexpected "${token.value}" in formula.`);
  };
  const power = () => {
    const base = primary();
    return accept("^") ? { type: "binary", operator: "^", left: base, right: nested(unary) } : base;
  };
  const unary = () => {
    if (accept("-")) return { type: "negate", value: nested(unary) };
    accept("+");
    return power();
  };
  const product = leftAssociative(unary, ["*", "/", "%"]);
  const sum = leftAssociative(product, ["+", "-"]);

  const tree = sum();
  if (position < tokens.length) throw new Error(`Unexpected "${tokens[position].value}" in formula.`);
  return tree;
}

export function evaluateExpression(tree, n) {
  switch (tree.type) {
    case "number": return tree.value;
    case "variable": return n;
    case "negate": return -evaluateExpression(tree.value, n);
    case "call": return FUNCTIONS[tree.name].run(...tree.args.map((arg) => evaluateExpression(arg, n)));
    default: {
      const a = evaluateExpression(tree.left, n);
      const b = evaluateExpression(tree.right, n);
      switch (tree.operator) {
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": return a / b;
        // Floored modulo, matching Luau rather than JavaScript.
        case "%": return a - Math.floor(a / b) * b;
        default: return a ** b;
      }
    }
  }
}

/** Render a parsed formula as fully parenthesised Luau source. */
export function expressionToLuau(tree) {
  switch (tree.type) {
    case "number": return String(tree.value);
    case "variable": return "n";
    case "negate": return `(-${expressionToLuau(tree.value)})`;
    case "call": return `${FUNCTIONS[tree.name].luau}(${tree.args.map(expressionToLuau).join(", ")})`;
    default: return `(${expressionToLuau(tree.left)} ${tree.operator} ${expressionToLuau(tree.right)})`;
  }
}
