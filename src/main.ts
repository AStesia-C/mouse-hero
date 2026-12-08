import "./styles.css";
import { boot } from "./app/GameApp";
import { installCrashGuard } from "./app/crash";

installCrashGuard();
boot();
