package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/chu0119/pojun/agent"
	"github.com/chu0119/pojun/db"
)

// The admission resolver observes both the live task and its committed row before
// any engine starts. It deliberately returns no agents, keeping this test queued.
func TestTaskAssignmentsCommittedBeforeFirstAdmission(t *testing.T) {
	requirePlannerTestDB(t)
	m, err := NewManager(t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	enabled, limit := m.ConcurrencyLimit()
	defer m.SetConcurrency(enabled, limit)
	if err := m.SetConcurrency(true, 1); err != nil {
		t.Fatal(err)
	}
	id, err := m.pg.SaveProfile(&db.LLMProfile{Name: "create-assignment", Format: "openai", Model: "never-called", APIKey: "test-only", BaseURL: "http://127.0.0.1:1/v1"})
	if err != nil {
		t.Fatal(err)
	}
	defer m.pg.DeleteProfile(id)
	engine := NewEngine(m)
	checked := 0
	engine.SetAuthoritativeAgentResolver(func(task *Task) (*agent.Planner, *agent.Worker) {
		row, err := m.pg.GetTask(taskIDInt(t, task.ID))
		if err != nil || row == nil {
			t.Fatalf("committed task: %v", err)
		}
		state := task.lifecycleSnapshot()
		if row.WorkerCount != 2 || row.PlannerLLMProfileID != id || len(row.WorkerLLMProfileIDs) != 3 || row.WorkerLLMProfileIDs[0] != id || row.WorkerLLMProfileIDs[1] != 0 || row.WorkerLLMProfileIDs[2] != id || state.PlannerLLMProfileID != id || state.WorkerCount != 2 {
			t.Fatalf("admission observed incomplete assignments: row=%+v state=%+v", row, state)
		}
		checked++
		return nil, nil
	})
	s := &Server{m: m, engine: engine, ctx: context.Background()}
	body := fmt.Sprintf(`{"description":"configuration only","goal":"no targets","worker_count":2,"worker_llm_profile_ids":[%d,0,%d],"planner_llm_profile_id":%d}`, id, id, id)
	rec := httptest.NewRecorder()
	s.createTask(rec, httptest.NewRequest(http.MethodPost, "/api/tasks", strings.NewReader(body)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST %d: %s", rec.Code, rec.Body.String())
	}
	var dto TaskDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &dto); err != nil {
		t.Fatal(err)
	}
	defer m.DeleteTask(dto.ID, DeleteTaskOptions{})
	task, ok := m.Task(dto.ID)
	if !ok || checked == 0 || !task.lifecycleSnapshot().Queued || engine.Started(dto.ID) || engine.ActiveLLMCalls(dto.ID) != 0 {
		t.Fatalf("create admission must stay queued without executing: checks=%d dto=%+v", checked, dto)
	}
	if dto.WorkerCount != 2 || dto.PlannerLLMProfileID != id || len(dto.WorkerLLMProfileIDs) != 3 {
		t.Fatalf("POST lost assignment DTO: %+v", dto)
	}
}

func TestTaskAssignmentReadinessMatchesExplicitRouting(t *testing.T) {
	requirePlannerTestDB(t)
	m, err := NewManager(t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	id, err := m.pg.SaveProfile(&db.LLMProfile{Name: "readiness-assignment", Format: "openai", Model: "never-called", APIKey: "test-only", BaseURL: "http://127.0.0.1:1/v1"})
	if err != nil {
		t.Fatal(err)
	}
	defer m.pg.DeleteProfile(id)
	task, err := m.CreateTaskWithOptions("config only", "no target", db.TaskCreateOptions{WorkerCount: 2, WorkerLLMProfileIDs: []int64{id}, PlannerLLMProfileID: id})
	if err != nil {
		t.Fatal(err)
	}
	defer m.DeleteTask(task.ID, DeleteTaskOptions{})
	s := &Server{m: m, provByProfile: map[int64]*provEntry{id: {prov: &scriptedLLMProvider{}, cfg: agent.Config{Model: "mock"}}}}
	if !s.taskRuntimeAvailable(task, "planner", "worker") {
		t.Fatal("explicit assignments should be ready without global/role/task default")
	}
	// Only the explicitly assigned first slot is ready. The unassigned second slot
	// uses task default and must not prevent the first slot from running.
	task.updateLifecycle(func(state *taskLifecycleState) { state.PlannerLLMProfileID = 9223372036854775807 })
	if s.taskRuntimeAvailable(task, "planner", "worker") {
		t.Fatal("missing explicit planner must not fall back")
	}
	task.updateLifecycle(func(state *taskLifecycleState) {
		state.PlannerLLMProfileID = id
		state.WorkerLLMProfileIDs = []int64{9223372036854775807}
	})
	if s.taskRuntimeAvailable(task, "worker") {
		t.Fatal("all unavailable worker slots should not be ready")
	}
	task.updateLifecycle(func(state *taskLifecycleState) { state.WorkerLLMProfileIDs = []int64{0} })
	if err := m.pg.SetAgentLLMProfile("worker", &id); err != nil {
		t.Fatal(err)
	}
	defer m.pg.SetAgentLLMProfile("worker", nil)
	if s.taskRuntimeAvailable(task, "worker") {
		t.Fatal("task-default slot incorrectly inherited role binding")
	}
	task.updateLifecycle(func(state *taskLifecycleState) { state.WorkerLLMProfileIDs = nil })
	if !s.taskRuntimeAvailable(task, "worker") {
		t.Fatal("empty assignment must retain legacy role binding")
	}
}
