import { Meteor } from "meteor/meteor";
import { registerRoutes } from "./routes.mjs";

registerRoutes(Meteor, process.env.ROUTE_QUEUE);
