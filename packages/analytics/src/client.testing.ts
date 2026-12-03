export default function PostHogClient() {
  return {
    capture() {},
    identify() {},
    alias() {},
    async flush() {},
    async getAllFlags() {
      return {};
    },
    async shutdown() {},
  };
}
