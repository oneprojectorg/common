export default function PostHogClient() {
  return {
    capture() {},
    identify() {},
    async getAllFlags() {
      return {};
    },
    async shutdown() {},
  };
}
