/**
 * @name Parameter that is never used
 * @description A parameter nobody reads makes a function harder to understand.
 * @kind problem
 * @problem.severity warning
 * @id js/example/unused-parameter
 */

import javascript

/** A function whose parameters somebody else decides. */
predicate isCallback(Function f) {
  exists(CallExpr call | call.getAnArgument() = f)
}

from Function f, Parameter p, SimpleParameter s
where
  p = f.getAParameter() and
  s = p and
  not exists(s.getVariable().getAnAccess()) and
  not isCallback(f) and
  not s.getName().matches("\\_%")
select p, "The parameter '" + s.getName() + "' of $@ is never used.", f, f.describe()
