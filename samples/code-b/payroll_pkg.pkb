CREATE OR REPLACE PACKAGE BODY payroll_pkg AS

  c_max_raise CONSTANT NUMBER := 0.15;
  e_too_much  EXCEPTION;

  FUNCTION yearly_cost (p_department IN employees.department_id%TYPE) RETURN NUMBER IS
    l_total NUMBER;
  BEGIN
    SELECT SUM(salary * 12 * (1 + NVL(commission_pct, 0)))
      INTO l_total
      FROM employees
     WHERE department_id = p_department;
    RETURN NVL(l_total, 0);
  END yearly_cost;

  PROCEDURE give_raise (p_department IN NUMBER, p_rate IN NUMBER) IS
    TYPE t_ids IS TABLE OF employees.employee_id%TYPE;
    l_ids t_ids;
  BEGIN
    IF p_rate > c_max_raise THEN
      RAISE e_too_much;
    END IF;

    SELECT employee_id BULK COLLECT INTO l_ids
      FROM employees WHERE department_id = p_department FOR UPDATE;

    FORALL i IN 1 .. l_ids.COUNT
      UPDATE employees SET salary = salary * (1 + p_rate) WHERE employee_id = l_ids(i);

    DBMS_OUTPUT.PUT_LINE(SQL%ROWCOUNT || ' salaries changed');
  EXCEPTION
    WHEN e_too_much THEN
      RAISE_APPLICATION_ERROR(-20001, 'No raise above ' || c_max_raise * 100 || ' percent');
  END give_raise;

END payroll_pkg;
/
