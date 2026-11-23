export function latestRequest() {
  let generation = 0;
  return () => {
    const current = ++generation;
    return () => current === generation;
  };
}
