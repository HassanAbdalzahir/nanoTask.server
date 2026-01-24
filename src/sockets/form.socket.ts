import { Server } from "socket.io";
import logger from "../utils/logger";

export const notifyFormReceived = (
  io: Server,
  form: any,
  recipientId: string
): void => {
  try {
    io.to(recipientId).emit("form:received", {
      type: "form:received",
      data: {
        formId: form.id,
        title: form.title,
        description: form.description,
        createdAt: form.createdAt,
      },
      message: `New form: ${form.title}`,
      isPersistent: true,
    });

    logger.info(`Form received notification sent to user: ${recipientId}`);
  } catch (error) {
    logger.error("Error sending form received notification:", error);
  }
};

export default notifyFormReceived;
