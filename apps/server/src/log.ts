type Fields = Record<string, string | number | boolean | null>;

function write(level: "info" | "error", msg: string, fields?: Fields) {
  console.log(
    JSON.stringify({ level, msg, ...fields, at: new Date().toISOString() }),
  );
}

export const log = {
  info(msg: string, fields?: Fields) {
    write("info", msg, fields);
  },
  error(msg: string, fields?: Fields) {
    write("error", msg, fields);
  },
};
