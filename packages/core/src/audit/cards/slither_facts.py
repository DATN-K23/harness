"""Asks Slither what each function reads, writes and calls. card-builder.ts runs this; everything else is TypeScript.

Usage: python -I slither_facts.py job.json

Input:  a folder of build-info files (solc AST, empty bytecode) written by solc.ts.
Output: one fact record per function and modifier, keyed by source file and byte offset, for card-builder.ts to join with
        the AST. Exit code 3 means Slither itself is missing; any other failure means it cannot process this project.
"""
import json
import logging
import os
import sys
from collections import defaultdict
from pathlib import Path


def load_slither(stage, build):
    try:
        from crytic_compile import CryticCompile
        from crytic_compile.platform.hardhat import Hardhat, hardhat_like_parsing
        from slither import Slither
    except ImportError as error:
        print(error, file=sys.stderr)
        sys.exit(3)

    logging.disable(logging.CRITICAL)
    partial = keep_going()

    class AstOnly(Hardhat):
        def compile(self, crytic_compile, **kwargs):
            hardhat_like_parsing(crytic_compile, self._target, Path(build), stage)

        def is_dependency(self, path):
            return False

        def _guessed_tests(self):
            return []

    os.chdir(stage)
    return Slither(CryticCompile(AstOnly(stage)), disable_solc_warnings=True), partial


def keep_going():
    """Slither gives up on the rest of a function, with only a log line, when it cannot resolve one name in it.

    The rest is kept here, and the functions with a statement that could not be read are returned, to be reported.
    """
    from slither.core.cfg.node import Node
    from slither.slithir import convert

    partial = set()
    generate, set_constant_types = Node.slithir_generation, convert.convert_constant_types

    def statement(node):
        try:
            generate(node)
        except AttributeError:
            partial.add(node.function)

    def constant_types(irs):
        # Only gives literals a more exact type, which no fact here depends on.
        try:
            set_constant_types(irs)
        except AttributeError:
            pass

    Node.slithir_generation, convert.convert_constant_types = statement, constant_types
    return partial


# ---------------------------------------------------------------------------------------------------------------------
# State reached through a storage pointer. Slither reports `positions[id].x = 1`, but not the same write made by a
# callee that received `positions[id]` as a storage parameter, or through a pointer that a callee returned. It also calls
# `pointer = positions[id]` a write to `positions`, although only the local pointer changes.
# ---------------------------------------------------------------------------------------------------------------------


def storage_access(functions):
    """Per function: the state variables it reads and writes, pointers through calls included, and those it points to."""
    from slither.core.variables.local_variable import LocalVariable
    from slither.core.variables.state_variable import StateVariable
    from slither.slithir.operations import Assignment, Delete, Index, InitArray, InternalCall, Length, LibraryCall, Member, OperationWithLValue, Return, Unpack
    from slither.slithir.variables import ReferenceVariable, TemporaryVariable, TupleVariable

    def is_pointer(v):
        return isinstance(v, LocalVariable) and v.is_storage

    ops = {f: [ir for node in f.nodes for ir in node.irs] for f in functions}
    origin = {f: defaultdict(set) for f in functions}
    writes, reads, returned = defaultdict(set), defaultdict(set), defaultdict(set)
    changed = True

    def add(target, values):
        nonlocal changed
        if values - target:
            target |= values
            changed = True

    def roots(f, v):
        if isinstance(v, ReferenceVariable):
            v = v.points_to_origin
        if isinstance(v, StateVariable):
            return {v}
        if is_pointer(v):
            return ({v} if v in f.parameters else set()) | origin[f][v]
        if isinstance(v, (TemporaryVariable, TupleVariable)):
            return set(origin[f][v])
        return set()

    while changed:
        changed = False
        for f in functions:
            for ir in ops[f]:
                if isinstance(ir, (InternalCall, LibraryCall)) and ir.function is not None:
                    callee = ir.function
                    passed = dict(zip(getattr(callee, "parameters", []), ir.arguments))

                    def seen_from_caller(values, keep_state):
                        found = set()
                        for v in values:
                            if v in passed:
                                found |= roots(f, passed[v])
                            elif keep_state and isinstance(v, StateVariable):
                                found.add(v)
                        return found

                    # A callee's own state access stays on the callee's card; only what the caller passed in moves up.
                    add(writes[f], seen_from_caller(writes[callee], False))
                    add(reads[f], seen_from_caller(reads[callee], False))
                    if ir.lvalue is not None:
                        add(origin[f][ir.lvalue], seen_from_caller(returned[callee], True))
                elif isinstance(ir, Return):
                    for v in ir.values:
                        add(returned[f], roots(f, v))
                elif isinstance(ir, Unpack):
                    add(origin[f][ir.lvalue], set(origin[f][ir.tuple]))
                elif isinstance(ir, Delete):
                    # Its lvalue is the variable that holds the deleted place, not the place itself.
                    add(writes[f], roots(f, ir.variable))
                elif isinstance(ir, InitArray) and is_pointer(ir.lvalue):
                    # `uint[] storage list = s.list` comes out as an array literal with one value.
                    for v in ir.init_values:
                        add(origin[f][ir.lvalue], roots(f, v))
                elif isinstance(ir, OperationWithLValue) and ir.lvalue is not None:
                    if isinstance(ir, Assignment) and is_pointer(ir.lvalue):
                        add(origin[f][ir.lvalue], roots(f, ir.rvalue))
                        continue
                    # Index, Member and Length only build a reference; the write is the operation that assigns to it.
                    if isinstance(ir.lvalue, (ReferenceVariable, StateVariable)) and not isinstance(ir, (Index, Member, Length)):
                        add(writes[f], roots(f, ir.lvalue))
                    for v in ir.read:
                        if isinstance(v, ReferenceVariable):
                            add(reads[f], roots(f, v))
            for v in f.returns:
                if is_pointer(v):
                    add(returned[f], set(origin[f][v]))

    def state_only(values):
        return {v for v in values if isinstance(v, StateVariable)}

    def pointed_to(f):
        return state_only(set().union(*(found for v, found in origin[f].items() if is_pointer(v))))

    return (lambda f: state_only(reads[f])), (lambda f: state_only(writes[f])), pointed_to


def place(x):
    return {"file": os.path.realpath(x.source_mapping.filename.absolute), "start": x.source_mapping.start}


def facts(slither, partial):
    from slither.core.declarations import Function, Modifier
    from slither.slithir.operations import Send, Transfer

    declared = [x for unit in slither.compilation_units for c in unit.contracts
                for x in c.functions_and_modifiers_declared if not x.is_constructor_variables]
    free = [x for unit in slither.compilation_units for x in unit.functions_top_level]
    pointer_reads, pointer_writes, pointed_to = storage_access(declared + free)
    records = []
    for x in declared:
        targets = [ir.function for ir in x.internal_calls] + [ir.function for ir in x.library_calls]
        external = {f"address.{ir.function_name}" for ir in x.low_level_calls}
        # Slither keeps these two apart from low-level calls, but they send ether to the same outside address.
        sent = {Send: "address.send", Transfer: "address.transfer"}
        external |= {sent[type(ir)] for node in x.nodes for ir in node.irs if type(ir) in sent}
        for contract, ir in x.high_level_calls:
            if isinstance(ir.function, Function):
                targets.append(ir.function)
            else:
                external.add(f"{contract.name}.{ir.function_name}")
        # Slither lists the modifiers of a function among its internal calls; they have their own field on the card.
        # Two files may each declare `Lib.f()`, so the place tells callees apart and not the name.
        calls = {tuple(place(t).values()): {**place(t), "name": t.canonical_name.split("(")[0]}
                 for t in targets if isinstance(t, Function) and not isinstance(t, Modifier)}
        # A constant is never written; Slither reports one when assembly uses it as a storage slot.
        written = (set(x.state_variables_written) - pointed_to(x)) | pointer_writes(x)
        writable = lambda v: not v.is_constant and (x.is_constructor or not v.is_immutable)
        records.append({
            **place(x), "signature": x.solidity_signature,
            "reads": sorted({v.canonical_name for v in {*x.state_variables_read, *pointer_reads(x)}}),
            "writes": sorted({v.canonical_name for v in written if writable(v)}),
            "calls": [calls[key] for key in sorted(calls)], "external": sorted(external),
            "partial": x in partial,
        })
    return records


if __name__ == "__main__":
    job = json.loads(Path(sys.argv[1]).read_text())
    sys.path[:0] = job["sitePackages"]
    Path(job["out"]).write_text(json.dumps(facts(*load_slither(job["stage"], job["build"]))))
