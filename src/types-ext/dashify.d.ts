declare module "dashify" {
  /** Turns "camelCase Words" into "camel-case-words". */
  export default function dashify(
    input: string,
    options?: { condense?: boolean },
  ): string;
}
