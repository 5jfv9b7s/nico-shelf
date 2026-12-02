import { handleAnalysisMessage } from './runtime/protocol.js';
// No DOM, storage, network, or authentication dependency enters this Worker.
self.onmessage = ({ data }) => {
  void handleAnalysisMessage(data, (message) => self.postMessage(message));
};
