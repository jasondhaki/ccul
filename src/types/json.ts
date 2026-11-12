/** Shape of T after JSON serialisation: Prisma Decimal → string, Date → ISO string, recursively. */
export type Jsonify<T> = T extends { toFixed(n?: number): string; d: number[] }
  ? string
  : T extends Date
    ? string
    : T extends (infer U)[]
      ? Jsonify<U>[]
      : T extends object
        ? { [K in keyof T]: Jsonify<T[K]> }
        : T;
