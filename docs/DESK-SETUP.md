# Connecting the phone to the X32

Desk Listen talks to the X32 over the network. You need a Wi-Fi router plugged into the desk, and the phone on that router's Wi-Fi. No computer is needed.

> Menu names below are from the X32's Setup screen. They can differ slightly between firmware versions.

## If you already have a router on the desk
(For example, someone mixes from an iPad or Android tablet.)

1. On the X32 press **SETUP**, then go to the **Network** tab. Write down the **IP address**, for example `192.168.1.64`.
2. On the phone, join the same Wi-Fi network the tablet uses.
3. Open the X32 EQ app → **Desk** tab → type the IP address → **Connect**.

The X32 serves up to **4 remote apps at once**. If the tablet, X32-Edit and this app are all connected and something stops updating, close one of them.

## If there is no router yet

You need a basic Wi-Fi router. It doesn't need internet.

1. **Plug in the router.** Run an Ethernet cable from one of the router's **LAN** ports (not the "Internet"/WAN port) to the network port on the back of the X32 (labelled **Remote**). Power the router on.
2. **Find the router's address range.** It's on the router's label or in its manual, for example `192.168.1.1`. That means the network is `192.168.1.x`.
3. **Give the X32 an address on that network.** On the X32 press **SETUP** → **Network** tab:
   - Turn **DHCP off** if it is shown, so the address never changes.
   - **IP address:** the same first three numbers as the router, with a last number that the router won't hand out to phones, for example `192.168.1.64`. Most routers hand out addresses from `.100` upwards; `.64` is usually safe.
   - **Subnet mask:** `255.255.255.0`
   - **Gateway:** the router's address, for example `192.168.1.1`
   - Confirm/apply the change.
4. **Join the phone to the router's Wi-Fi.** If the phone says *"Wi-Fi has no internet access"*, choose to **stay connected** / **keep Wi-Fi connection**.
5. **Stop the phone from switching to mobile data.** On a Samsung: Settings → Connections → Wi-Fi → ⋮ (top right) → **Intelligent Wi-Fi** → turn **Switch to mobile data** off. The app already tries to keep desk traffic on Wi-Fi, but this avoids drop-outs.
6. Open the app → **Desk** → type the X32's IP (`192.168.1.64` in this example) → **Connect**.

## If it won't connect
- **Check the address.** Is the phone on the router's Wi-Fi, and is the IP typed exactly as the desk shows it?
- **Check the network.** Do the first three numbers of the X32's IP match the router's?
- **Check the cable.** Is it in a **LAN** port on the router, not the Internet/WAN port?
- **Restart the router** and wait a minute.
- **Check other apps.** Are four other remote apps already connected? Close one.

## What the app changes on the desk
Only the **RTA source** (which channel the desk's own RTA screen analyses), and only after you confirm. It remembers what it was before and offers to put it back when you disconnect. It never changes EQ, faders, routing or anything else in this version.
