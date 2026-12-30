#!/usr/bin/env python3
"""Independent check of the simulation model.

This is a second implementation of docs/MODEL.md, in another language, that
shares no code with the simulator. It favours obvious code over speed: nothing
is cached, and every price and rate is worked out again whenever it is needed.
The script asks the JavaScript engine to play many random scenarios, plays the
same ones here, and compares every unlock, purchase count and cash total.

Usage: python3 verification/verify_model.py [number of random scenarios]
"""

import json
import math
import multiprocessing
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INF = float("inf")
EPS = 1e-6
UTILITY = {"businessCost", "upgradeCost", "investmentCost", "rebirthCost", "offlineEfficiency", "offlineCapHours"}
ADDITIVE = {"offlineEfficiency", "offlineCapHours"}


def formula(f, n):
    kind = f["type"]
    if kind == "exponential":
        return f["base"] * math.pow(f["growth"], n)
    if kind == "polynomial":
        return f["base"] * math.pow(n + 1, f["power"])
    if kind == "linear":
        return f["base"] + n * f["increment"]
    if kind == "table":
        return f["values"][min(n, len(f["values"]) - 1)]
    if kind == "diminishing":
        return math.prod(1 + f["bonus"] / (1 + f["diminishing"] * i) for i in range(n))
    if kind == "additive":
        return 1 + n * f["bonus"]
    if kind == "compound":
        return math.pow(1 + f["bonus"], n)
    if kind == "power":
        return math.pow(n + 1, f["power"])
    # Only this project's own test formulas reach this point, and only after
    # checking that they hold nothing but numbers, operators, n and max().
    text = f["expression"]
    if not re.fullmatch(r"(?:[0-9.+\-*/^(), n]|max)+", text):
        raise ValueError("unexpected formula: " + text)
    return eval(text.replace("^", "**"), {"__builtins__": {}}, {"n": n, "max": max})


def shift_average(e):
    if e["workSeconds"] == 0:
        return 1.0
    area = e["workSeconds"] * (1 + e["tiredEfficiency"]) / 2
    return area / (e["workSeconds"] + e["restSeconds"])


def shift_between(e, start, stop):
    """Average efficiency over a window, by walking through the shifts one at a time."""
    work, cycle = e["workSeconds"], e["workSeconds"] + e["restSeconds"]
    area, k = 0.0, int(start // cycle)
    while k * cycle < stop:
        a, b = max(start, k * cycle), min(stop, k * cycle + work)
        if b > a:
            level = lambda t: 1 - (1 - e["tiredEfficiency"]) * (t - k * cycle) / work
            area += (level(a) + level(b)) / 2 * (b - a)
        k += 1
    return area / (stop - start)


class Player:
    def __init__(self, s):
        self.s = s
        self.act = s["player"]["activity"]
        self.sessions = self.act["mode"] == "sessions"
        self.cash = s["player"]["startingCash"]
        self.earned = self.unpaid = self.short_time = 0.0
        self.points = s["skillPoints"]["starting"]
        self.spent_points = 0
        self.time = self.played = 0.0
        self.rebirths = self.events = self.layoffs = 0
        self.owned = {s["businesses"][0]["id"]}
        self.levels = {u["id"]: 0 for u in s["upgrades"]}
        self.staff = {e["id"]: 0 for e in s["employees"]}
        self.hired_at = {}
        self.machines = {m["id"]: 0 for m in s["equipment"]}
        self.skills = set()
        self.striking = False
        self.offers = set()
        self.first = {s["businesses"][0]["id"]: (0, 0)}
        self.rebirth_times = []

    # ---- rates ----
    def modifier(self, kind, business=None):
        total = 0.0 if kind in ADDITIVE else 1.0
        sources = [e for k in self.s["skills"] if k["id"] in self.skills for e in k["effects"]]
        sources += [e for o in self.s["offers"] if o["id"] in self.offers for e in o["effects"]]
        for e in sources:
            if e["type"] == kind and (e["target"] is None or e["target"] == business):
                total = total + e["value"] if kind in ADDITIVE else total * e["value"]
        for u in self.s["upgrades"]:
            effect, where = u["effect"], u["target"]
            if effect == "income" and where is not None:
                effect = "businessIncome"
            if effect == kind and (where is None or where == business):
                total *= math.pow(u["multiplier"], self.levels[u["id"]])
        return total

    def rates(self, window=None):
        """(revenue, running costs) per second at full activity."""
        x = self.s["expenses"]
        everyone = formula(self.s["rebirth"]["bonus"], self.rebirths) * self.s["player"]["paidMultiplier"] * self.modifier("income")
        revenue, wages, upkeep = 0.0, 0.0, x["overheadPerSecond"]
        for b in self.s["businesses"]:
            if b["id"] not in self.owned:
                continue
            upkeep += b["upkeepPerSecond"]
            base, labour = b["income"], 0.0
            for e in self.s["employees"]:
                n = self.staff[e["id"]]
                if e["business"] != b["id"] or n == 0:
                    continue
                if window and not e["staggered"] and e["workSeconds"] > 0:
                    t0 = self.hired_at[e["id"]]
                    level = shift_between(e, window[0] - t0, window[1] - t0)
                else:
                    level = shift_average(e)
                level *= self.modifier("labour", b["id"]) * (x["strikeEfficiency"] if self.striking else 1)
                base += n * level * e["incomePerSecond"]
                labour += n * level * e["labour"]
                wages += n * e["wagePerSecond"]
            mine = [m for m in self.s["equipment"] if m["business"] == b["id"]]
            speed = self.modifier("production", b["id"])
            manual = [m for m in mine if m["labourNeeded"] > 0]
            made = sum(self.machines[m["id"]] * m["unitsPerSecond"] for m in mine if m["labourNeeded"] == 0) * speed
            needed = sum(self.machines[m["id"]] * m["labourNeeded"] for m in manual)
            if needed > 0:
                made += sum(self.machines[m["id"]] * m["unitsPerSecond"] for m in manual) * speed * min(1, labour / needed)
            upkeep += sum(self.machines[m["id"]] * m["upkeepPerSecond"] for m in mine)
            if b["demandPerSecond"] is not None:
                made = min(made, b["demandPerSecond"] * self.modifier("demand", b["id"]))
            revenue += (base + made * b["unitPrice"]) * self.modifier("businessIncome", b["id"]) * everyone
        return revenue, wages * self.modifier("wages") + upkeep * self.modifier("expenses")

    def shares(self, online=True):
        offline = min(1, self.act["offlineEfficiency"] + self.modifier("offlineEfficiency"))
        if not self.sessions:
            f = self.act["activeFraction"]
            return f + (1 - f) * offline, f + (1 - f) * self.act["offlineExpenseRate"]
        return (1, 1) if online else (offline, self.act["offlineExpenseRate"])

    def net(self):
        revenue, costs = self.rates()
        a, b = self.shares()
        return revenue * a * (1 - self.s["expenses"]["taxRate"]) - costs * b

    # ---- skills ----
    def skill(self, i):
        return next(k for k in self.s["skills"] if k["id"] == i)

    def rivals(self, k):
        return set(k["excludes"]) | {o["id"] for o in self.s["skills"] if k["id"] in o["excludes"]}

    def available(self, k):
        if k["id"] in self.skills or self.rivals(k) & self.skills or self.rebirths < k["minRebirths"]:
            return False
        have = [r in self.skills for r in k["requires"]]
        return not have or (any(have) if k["requiresMode"] == "any" else all(have))

    def needed(self):
        order = []

        def visit(i):
            if i in order:
                return
            k = self.skill(i)
            for r in k["requires"][:1] if k["requiresMode"] == "any" else k["requires"]:
                visit(r)
            order.append(i)

        for b in self.s["businesses"]:
            for i in b["requiresSkills"]:
                visit(i)
        return order

    def wanted(self):
        return self.s["player"]["skillPriority"] + self.needed()

    def spoils_plan(self, k):
        return any(w in self.rivals(k) and w not in self.skills for w in self.wanted())

    def skill_gain(self, k):
        before = self.net()
        self.skills.add(k["id"])
        after = self.net()
        self.skills.remove(k["id"])
        return after - before

    def spend_points(self):
        while True:
            left = self.points - self.spent_points
            plan = [self.skill(w) for w in self.wanted()]
            plan = [k for k in plan if k["currency"] == "points" and self.available(k)]
            if plan:
                if plan[0]["cost"] > left:
                    return
                choice = plan[0]
            else:
                can = [k for k in self.s["skills"] if k["currency"] == "points" and k["cost"] <= left and self.available(k) and not self.spoils_plan(k)]
                if not can:
                    return
                choice = max(can, key=lambda k: self.skill_gain(k) / max(k["cost"], 1e-9))
            self.spent_points += choice["cost"]
            self.skills.add(choice["id"])
            self.events += 1

    # ---- goals ----
    def in_reach(self):
        for b in self.s["businesses"]:
            if b["id"] not in self.owned and all(r in self.owned for r in b["requiresBusinesses"]):
                if self.rebirths >= b["rebirths"] and all(k in self.skills for k in b["requiresSkills"]):
                    yield b, b["cost"] * self.modifier("businessCost")

    def buy_businesses(self):
        again = True
        while again:
            again = False
            for b in self.s["businesses"]:
                match = [p for x, p in self.in_reach() if x["id"] == b["id"]]
                if match and self.earned >= b["minEarned"] and self.cash >= match[0]:
                    self.cash -= match[0]
                    self.owned.add(b["id"])
                    if b["id"] not in self.first:
                        self.first[b["id"]] = (self.time, self.played)
                        self.points += self.s["skillPoints"]["perBusiness"]
                    self.events += 1
                    again = True

    def rebirth_price(self):
        r = self.s["rebirth"]
        if not r["enabled"] or self.rebirths >= r["maxRebirths"]:
            return INF
        if r["requiredBusiness"] is not None and r["requiredBusiness"] not in self.owned:
            return INF
        return formula(r["cost"], self.rebirths) * self.modifier("rebirthCost")

    def do_rebirth(self, price):
        r = self.s["rebirth"]
        self.cash = max(self.s["player"]["startingCash"], min(self.cash * r["keepCap"], price * r["keepFraction"]))
        self.rebirths += 1
        self.points += self.s["skillPoints"]["perRebirth"]
        if r["resets"]["businesses"]:
            self.owned = {self.s["businesses"][0]["id"]}
        if r["resets"]["upgrades"]:
            self.levels = dict.fromkeys(self.levels, 0)
        if r["resets"]["employees"]:
            self.staff = dict.fromkeys(self.staff, 0)
        if r["resets"]["equipment"]:
            self.machines = dict.fromkeys(self.machines, 0)
        if r["resets"]["skills"]:
            self.skills, self.spent_points = set(), 0
        self.rebirth_times.append((self.time, self.played))
        self.events += 1

    def wait(self):
        net = self.net()
        revenue = self.rates()[0] * self.shares()[0]

        def saving(price):
            return 0 if self.cash >= price else (price - self.cash) / net if net > 0 else INF

        waits = [saving(self.rebirth_price())]
        for b, price in self.in_reach():
            t = saving(price)
            if self.earned < b["minEarned"]:
                t = max(t, (b["minEarned"] - self.earned) / revenue if revenue > 0 else INF)
            waits.append(t)
        return min(waits)

    # ---- investing ----
    def price(self, base, growth, count, kind):
        return base * math.pow(growth, count) * self.modifier(kind)

    def options(self):
        """Each option is (cost, gain, utility, function that buys it)."""
        now = self.net()

        def trial(table, changes):
            for key, n in changes:
                table[key[0]][key[1]] += n
            gain = self.net() - now
            for key, n in changes:
                table[key[0]][key[1]] -= n
            return gain

        books = {"u": self.levels, "e": self.staff, "m": self.machines}

        def buyer(changes):
            def buy():
                for (book, key), n in changes:
                    if book == "e" and books[book][key] == 0:
                        self.hired_at[key] = self.time
                    books[book][key] += n
            return buy

        for u in self.s["upgrades"]:
            if self.levels[u["id"]] < u["maxLevel"] and (u["target"] is None or u["target"] in self.owned):
                change = [(("u", u["id"]), 1)]
                yield self.price(u["baseCost"], u["costGrowth"], self.levels[u["id"]], "upgradeCost"), trial(books, change), u["effect"] in UTILITY, buyer(change)
        for e in self.s["employees"]:
            if self.staff[e["id"]] < e["maxCount"] and e["business"] in self.owned:
                change = [(("e", e["id"]), 1)]
                yield self.price(e["hireCost"], e["costGrowth"], self.staff[e["id"]], "investmentCost"), trial(books, change), False, buyer(change)
        for m in self.s["equipment"]:
            if self.machines[m["id"]] >= m["maxCount"] or m["business"] not in self.owned:
                continue
            cost = self.price(m["cost"], m["costGrowth"], self.machines[m["id"]], "investmentCost")
            change = [(("m", m["id"]), 1)]
            yield cost, trial(books, change), False, buyer(change)
            if m["labourNeeded"] == 0:
                continue
            boost = self.modifier("labour", m["business"])
            here = [e for e in self.s["employees"] if e["business"] == m["business"]]
            supply = {e["id"]: e["labour"] * shift_average(e) * boost for e in here}
            missing = m["labourNeeded"] + sum(self.machines[o["id"]] * o["labourNeeded"] for o in self.s["equipment"] if o["business"] == m["business"])
            missing -= sum(self.staff[e["id"]] * supply[e["id"]] for e in here)
            usable = [e for e in here if supply[e["id"]] > 0 and self.staff[e["id"]] < e["maxCount"]]
            if missing <= 1e-9 or not usable:
                continue
            cheapest = min(usable, key=lambda e: self.price(e["hireCost"], e["costGrowth"], self.staff[e["id"]], "investmentCost") / supply[e["id"]])
            have = self.staff[cheapest["id"]]
            crew = min(cheapest["maxCount"] - have, math.ceil(missing / supply[cheapest["id"]] - 1e-9))
            cost += sum(self.price(cheapest["hireCost"], cheapest["costGrowth"], have + k, "investmentCost") for k in range(crew))
            change = [(("m", m["id"]), 1), (("e", cheapest["id"]), crew)]
            yield cost, trial(books, change), False, buyer(change)
        parents = {r for k in self.s["skills"] for r in k["requires"]}
        for k in self.s["skills"]:
            if k["currency"] == "cash" and self.available(k) and not self.spoils_plan(k):
                useful = k["id"] in parents or not k["effects"] or any(e["type"] in UTILITY for e in k["effects"]) or k["id"] in self.wanted()
                yield k["cost"], self.skill_gain(k), useful, (lambda i=k["id"]: self.skills.add(i))

    def invest(self):
        limit = INF if self.s["player"]["strategy"] == "spender" else self.wait()
        options = [o for o in self.options() if o[0] <= self.cash]
        paying = [o for o in options if o[1] > 0 and o[0] / o[1] < limit]
        if paying:
            choice = min(paying, key=lambda o: o[0] / o[1])
        else:
            extras = [o for o in options if o[2] and o[1] >= 0 and o[0] <= self.cash * 0.05]
            if not extras:
                return False
            choice = min(extras, key=lambda o: o[0])
        self.cash -= choice[0]
        choice[3]()
        self.events += 1
        return True

    def update_offers(self):
        self.offers = set()
        for o, start, stop in self.windows():
            clock = self.time if o["clock"] == "elapsed" else self.played
            if start - EPS <= clock < stop - EPS:
                self.offers.add(o["id"])

    def windows(self):
        for o in self.s["offers"]:
            if o["id"] in self.s["player"]["ownedOffers"]:
                start = o["startHours"] * 3600
                yield o, start, start + (o["durationMinutes"] * 60 * o["quantity"] if o["type"] == "boost" else INF)

    # ---- the clock ----
    def play(self):
        s, act = self.s, self.act
        end = s["simulation"]["durationHours"] * 3600
        period = 86400 / act["sessionsPerDay"] if self.sessions else INF
        length = min(period, act["sessionMinutes"] * 60) if self.sessions else INF
        online, day, cap_end = True, 0, INF
        self.update_offers()
        while self.time < end - EPS:
            stops = [end]
            if online:
                stops.append(self.time + s["simulation"]["stepSeconds"])
            if self.sessions:
                stops.append(day * period + length if online else (day + 1) * period)
                if not online:
                    stops.append(cap_end)
            pace = (1 if online else 0) if self.sessions else act["activeFraction"]
            for o, start, stop in self.windows():
                for edge in (start, stop):
                    if o["clock"] == "elapsed":
                        stops.append(edge)
                    elif pace > 0 and edge > self.played + EPS:
                        stops.append(self.time + (edge - self.played) / pace)
            target = min(t for t in stops if t > self.time + EPS)
            dt = target - self.time

            paid = online or cap_end > self.time + EPS
            if paid:
                revenue, costs = self.rates((self.time, target) if online else None)
                a, b = self.shares(online)
                income = revenue * dt * a
                self.earned += income
                self.cash += income * (1 - s["expenses"]["taxRate"]) - costs * dt * b
            broke = self.cash < 0
            if broke:
                self.unpaid -= self.cash
                self.cash = 0.0
                self.short_time += dt
            was_online = online
            self.time = target
            self.played += dt * pace
            if broke and s["expenses"]["onShortage"] == "layoff":
                staffed = [e for e in s["employees"] if self.staff[e["id"]] and e["business"] in self.owned and e["wagePerSecond"] > 0]
                if staffed:
                    self.staff[max(staffed, key=lambda e: e["wagePerSecond"])["id"]] -= 1
                    self.layoffs += 1
                    self.events += 1
            self.striking = broke and s["expenses"]["onShortage"] == "strike"
            if self.sessions:
                if online and self.time >= day * period + length - EPS and length < period - EPS:
                    online = False
                    cap_end = self.time + (act["offlineCapHours"] + self.modifier("offlineCapHours")) * 3600
                elif self.time >= (day + 1) * period - EPS:
                    day, online = day + 1, True
            self.update_offers()
            if was_online or online:
                self.spend_points()
                self.buy_businesses()
                price = self.rebirth_price()
                if self.cash >= price:
                    self.do_rebirth(price)
                elif s["player"]["strategy"] != "rush":
                    for _ in range(s["player"]["purchasesPerStep"]):
                        if not self.invest():
                            break


def compare(scenario, js):
    p = Player(scenario)
    p.play()
    problems = []

    def same(label, mine, theirs):
        if mine is None or theirs is None:
            ok = mine is theirs
        else:
            ok = abs(mine - theirs) <= 1e-6 * max(1, abs(mine), abs(theirs))
        if not ok:
            problems.append("%s: python %r, javascript %r" % (label, mine, theirs))

    for b, m in zip(scenario["businesses"], js["milestones"]):
        mine = p.first.get(b["id"], (None, None))
        same("unlock " + b["id"], mine[0], m and m["elapsed"])
        same("unlock (played) " + b["id"], mine[1], m and m["playtime"])
    same("rebirths", p.rebirths, js["rebirths"])
    for i, (a, b) in enumerate(zip(p.rebirth_times, js["rebirthTimes"])):
        same("rebirth %d" % (i + 1), a[0], b["elapsed"])
    for label, mine, theirs in [
        ("cash", p.cash, js["cash"]), ("earned", p.earned, js["earned"]), ("played", p.played, js["played"]),
        ("unpaid", p.unpaid, js["ledger"]["unpaid"]), ("shortage", p.short_time, js["shortage"]["seconds"]),
        ("layoffs", p.layoffs, js["shortage"]["layoffs"]), ("events", p.events, js["eventCount"]),
    ]:
        same(label, mine, theirs)
    for label, items, mine, theirs in [
        ("upgrade", "upgrades", p.levels, js["upgrades"]), ("staff", "employees", p.staff, js["employees"]), ("machine", "equipment", p.machines, js["machines"]),
    ]:
        for item, value in zip(scenario[items], theirs):
            same("%s %s" % (label, item["id"]), mine[item["id"]], value)
    for item, value in zip(scenario["skills"], js["skills"]):
        same("skill " + item["id"], int(item["id"] in p.skills), int(value))
    return problems, p


def check(line):
    case = json.loads(line)
    problems, p = compare(case["scenario"], case["result"])
    used = {"rebirths": p.rebirths, "upgrades": sum(p.levels.values()), "staff": sum(p.staff.values()), "machines": sum(p.machines.values()), "skills": len(p.skills), "shortages": p.short_time, "layoffs": p.layoffs}
    return case["scenario"]["name"], problems, used


def main():
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 200
    output = subprocess.run(["node", str(ROOT / "verification" / "export_cases.js"), str(count)], check=True, stdout=subprocess.PIPE).stdout
    lines = output.decode().splitlines()
    failed, mechanics = 0, {}
    # Leave some processors free for whatever else the computer is doing.
    with multiprocessing.Pool(max(1, min(6, (os.cpu_count() or 2) // 2))) as pool:
        for name, problems, used in pool.imap(check, lines):
            for key, value in used.items():
                mechanics[key] = mechanics.get(key, 0) + (value > 0)
            if problems:
                failed += 1
                if failed <= 5:
                    print("MISMATCH in %s\n  %s" % (name, "\n  ".join(problems[:6])))
    print("%d of %d scenarios match." % (len(lines) - failed, len(lines)))
    print("Scenarios that used each mechanic: " + ", ".join("%s %d" % item for item in mechanics.items()))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
