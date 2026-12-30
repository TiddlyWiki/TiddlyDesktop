/*
What lets the sync through the firewall of a Linux computer. The install.sh of the tar.gz asks this, see scripts/linux-install.sh: node firewall.js <folder with the settings>
Says one thing in each line: "name ufw", "port 26000", "network 192.168.1.0/24", then "open <command>" and "close <command>" for each command that is needed, for the shell and
with sudo. Only computers in the same network get through. No name: no firewall is active. "other": one that we do not know.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), {spawnSync} = require("child_process"), {isNear, usualPort} = require("./brain/wire"), renamed = require("./renamed");

// The networks this computer is in, {name of the interface, its network}. Not those of containers and the like, which are inside of it, and not a single address, as a VPN has it.
function networks(all = os.networkInterfaces()) {
	return Object.entries(all).flatMap(([name, list]) => list.filter(i => !i.internal && i.family === "IPv4" && isNear(i.address) && !/^(?:docker|br-|veth|virbr|podman|cni|lxc|lxd|incus|vmnet|vboxnet)/.test(name)).map(({address, netmask, cidr}) => {
		const mask = netmask.split(".");
		return {name, net: address.split(".").map((n, k) => n & mask[k]).join(".") + "/" + String(cidr).split("/")[1]};
	})).filter(({net}, i, list) => !net.endsWith("/32") && list.findIndex(o => o.net === net) === i);
}

// The one the sync has, or will have
function portOf(data) {
	const now = path.basename(data) === renamed.NOW ? renamed.place(path.dirname(data)) : data;
	try { return JSON.parse(fs.readFileSync(path.join(now, "sync", "devices.json"), "utf8")).port || usualPort(data); } catch(e) { return usualPort(data); }
}

const KINDS = {
	ufw: ({net}, port) => [["sudo ufw allow from " + net + " to any port " + port], ["sudo ufw delete allow from " + net + " to any port " + port]],
	// Now, and after the next start. --reload would drop what somebody else has only allowed for now.
	firewalld({net, zone}, port) {
		const all = how => ["tcp", "udp"].flatMap(protocol => ["", " --permanent"].map(when => "sudo firewall-cmd -q" + when + (zone ? " --zone=" + zone : "") + " --" + how + "-rich-rule='rule family=\"ipv4\" source address=\"" + net + "\" port port=\"" + port + "\" protocol=\"" + protocol + "\" accept'"));
		return [all("add"), all("remove")];
	}
};

// None of this needs root
function active({read = file => fs.readFileSync(file, "utf8"), runs = name => spawnSync("systemctl", ["is-active", "--quiet", name], {stdio: "ignore", timeout: 5000}).status === 0} = {}) {
	let ufw = "";
	try { ufw = read("/etc/ufw/ufw.conf"); } catch(e) { /* it is not there */ }
	return /^\s*ENABLED\s*=\s*["']?yes/im.test(ufw) ? "ufw" : runs("firewalld") ? "firewalld" : runs("nftables") || runs("iptables") ? "other" : "";
}
function zoneOf(name) {
	const {status, stdout} = spawnSync("firewall-cmd", ["--get-zone-of-interface=" + name], {encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"]}), zone = String(stdout).trim();
	return status === 0 && /^[\w-]+$/.test(zone) ? zone : "";
}

function lines(kind, port, nets) {
	const commands = KINDS[kind] ? nets.map(net => KINDS[kind](net, port)) : [];
	return [...(kind ? ["name " + kind] : []), "port " + port, ...nets.map(({net}) => "network " + net), ...["open", "close"].flatMap((word, k) => commands.flatMap(c => c[k].map(command => word + " " + command)))];
}

module.exports = {networks, portOf, active, lines};
if(require.main === module) {
	const kind = active(), nets = networks();
	console.log(lines(kind, portOf(process.argv[2]), kind === "firewalld" ? nets.map(n => Object.assign(n, {zone: zoneOf(n.name)})) : nets).join("\n"));
}
